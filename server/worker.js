// Cloudflare entry point (wrangler.toml). The game's files are served as static assets (dist/, from `npm run build`);
// /ws/<CODE> opens a WebSocket to that room's Durable Object, one per room code, which runs server/room.js;
// /api/scores is the single-player leaderboard, one Durable Object for everyone (server/scores.js).
// /api/gm/rooms is the game master's list of live rooms (server/gm.js): admin key only.
// /api/gm/chat (read the admin inbox) and /api/gm/reply (answer a player): chat to the admin (server/chat.js), admin key only.
// /solo is the single-player hub (server/solo.js): games connect while you play, and only send anything while the
// game master is watching.
import { DurableObject } from 'cloudflare:workers';
import { Room } from './room.js';
import { Solo } from './solo.js';
import { addScore, startRun, removeScore, top } from './scores.js';
import { keyOk, bearerOk, applyReport, roomList, cors } from './gm.js';
import { addInbox, inboxAfter, chatText } from './chat.js';

const CODE = /^[A-Z2-9]{4,6}$/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/ws\/([^/]+)$/);
    if (m) {
      const code = m[1].toUpperCase();
      if (!CODE.test(code)) return new Response('bad room code', { status: 400 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    if (url.pathname === '/solo') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      return env.SOLO.get(env.SOLO.idFromName('hub')).fetch(req);
    }
    if (url.pathname === '/api/scores' || url.pathname === '/api/scores/start') {
      if (req.method !== 'GET' || url.pathname !== '/api/scores') {
        const res = await env.SCORES.get(env.SCORES.idFromName('global')).fetch(req);
        // a new time or a removed one: drop the cached list so the board shows it straight away
        if ((req.method === 'DELETE' || (req.method === 'POST' && url.pathname === '/api/scores')) && res.ok) await caches.default.delete(new Request(url.origin + '/api/scores'));
        return res;
      }
      // reads are cached at the edge for 30 s, so opening the leaderboard rarely touches the Durable Object
      const cache = caches.default, key = new Request(url.origin + '/api/scores');
      let res = await cache.match(key);
      if (!res) { res = await env.SCORES.get(env.SCORES.idFromName('global')).fetch(req); if (res.ok) { res = new Response(res.body, res); res.headers.set('cache-control', 'public, max-age=30'); await cache.put(key, res.clone()); } }
      return res;
    }
    if (url.pathname === '/api/gm/rooms') {
      const h = cors(req.headers.get('origin'));
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
      if (!bearerOk(req, env.ADMIN_KEY)) return new Response('no', { status: 403, headers: h });
      const res = await env.REGISTRY.get(env.REGISTRY.idFromName('global')).fetch('https://registry/list');
      return new Response(res.body, { headers: { ...h, 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/api/gm/chat' || url.pathname === '/api/gm/reply') {
      const h = cors(req.headers.get('origin'));
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
      if (!bearerOk(req, env.ADMIN_KEY)) return new Response('no', { status: 403, headers: h });
      const reg = env.REGISTRY.get(env.REGISTRY.idFromName('global')), out = (o) => new Response(JSON.stringify(o), { headers: { ...h, 'content-type': 'application/json', 'cache-control': 'no-store' } });
      if (url.pathname === '/api/gm/chat') return out(await (await reg.fetch(`https://registry/chat?after=${Number(url.searchParams.get('after')) || 0}`)).json());
      // reply {where: 'solo' | room code, id (null: the whole room), text}
      const b = await req.json().catch(() => null), text = chatText(b?.text);
      if (!text || !b?.where) return out({ ok: false, msg: 'nothing to send' });
      const where = String(b.where).toUpperCase();
      const stub = where === 'SOLO' ? env.SOLO.get(env.SOLO.idFromName('hub')) : CODE.test(where) ? env.ROOMS.get(env.ROOMS.idFromName(where)) : null;
      if (!stub) return out({ ok: false, msg: 'no such place' });
      const r = await (await stub.fetch('https://internal/say', { method: 'POST', body: JSON.stringify({ id: b.id ?? null, text }) })).json().catch(() => ({ ok: false }));
      if (r.ok) await reg.fetch('https://registry/chat', { method: 'POST', body: JSON.stringify({ from: 'admin', name: 'admin', where: where === 'SOLO' ? 'solo' : where, id: b.id ?? null, text }) });
      return out(r.ok ? { ok: true } : { ok: false, msg: 'they\'re not playing any more' });
    }
    return env.ASSETS.fetch(req);
  },
};
// a player's message for the admin → the inbox (RegistryDO)
const toInbox = (env, m) => env.REGISTRY.get(env.REGISTRY.idFromName('global')).fetch('https://registry/chat', { method: 'POST', body: JSON.stringify({ ...m, from: 'player' }) }).catch(() => {});

// One room. Uses the WebSocket Hibernation API: while nobody sends anything (a quiet lobby) Cloudflare can evict the
// object from memory and stop billing its time, and the next message wakes it, rebuilt from what each socket keeps
// (Room.persist / restore). The lobby's keep-alive is a plain "ping" answered by Cloudflare itself without waking it.
export class RoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.room = null; this.socks = new WeakMap();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  sock(ws) {
    let s = this.socks.get(ws);
    if (!s) { s = { ws, send: (m) => ws.send(m), close: () => ws.close() }; this.socks.set(ws, s); }
    return s;
  }
  load(code) {
    if (this.room) return this.room;
    const all = this.ctx.getWebSockets().map((ws) => [this.sock(ws), ws.deserializeAttachment()]);
    code ||= all.find(([, a]) => a?.meta)?.[1].meta.code || 'ROOM';
    const room = this.room = new Room(code);
    room.restore(all);
    room.onDirty = () => { for (const [s, saved] of room.persist()) try { s.ws.serializeAttachment(saved); } catch { /* closed */ } };
    room.gmKey = (k) => keyOk(k, this.env.ADMIN_KEY);
    room.onAdmin = (m) => toInbox(this.env, m);
    // tell the room list what changed, at most every 2 s (each one is a request on the free plan)
    room.onReport = (r) => {
      this.report = r; if (this.reportT) return;
      this.reportT = setTimeout(() => {
        this.reportT = null;
        this.env.REGISTRY.get(this.env.REGISTRY.idFromName('global')).fetch('https://registry/report', { method: 'POST', body: JSON.stringify(this.report) }).catch(() => {});
      }, 2000);
    };
    return room;
  }
  async fetch(req) {
    const u = new URL(req.url);
    if (u.hostname === 'internal') {                       // from the worker only (outside requests here must be websockets)
      const b = await req.json().catch(() => ({}));
      return Response.json({ ok: this.ctx.getWebSockets().length > 0 && this.load().adminSay(b.id, b.text) });
    }
    const code = u.pathname.split('/').pop().toUpperCase();
    const room = this.load(code);
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    room.open(this.sock(server));
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) { if (typeof msg === 'string') this.load().message(this.sock(ws), msg); }
  webSocketClose(ws) { this.load().close(this.sock(ws)); try { ws.close(); } catch { /* already closed */ } }
  webSocketError(ws) { this.load().close(this.sock(ws)); }
}

// The single-player hub (server/solo.js), hibernating like a room: a keep-alive 'ping' never wakes it.
export class SoloDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.hub = null; this.socks = new WeakMap();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  sock(ws) {
    let s = this.socks.get(ws);
    if (!s) { s = { ws, send: (m) => ws.send(m), close: () => ws.close() }; this.socks.set(ws, s); }
    return s;
  }
  load() {
    if (this.hub) return this.hub;
    const hub = this.hub = new Solo();
    hub.restore(this.ctx.getWebSockets().map((ws) => [this.sock(ws), ws.deserializeAttachment()]));
    hub.gmKey = (k) => keyOk(k, this.env.ADMIN_KEY);
    hub.onAdmin = (m) => toInbox(this.env, m);
    hub.onDirty = () => { for (const [s, saved] of hub.persist()) try { s.ws.serializeAttachment(saved); } catch { /* closed */ } };
    return hub;
  }
  async fetch(req) {
    if (new URL(req.url).hostname === 'internal') { const b = await req.json().catch(() => ({})); return Response.json({ ok: this.load().adminSay(b.id, b.text) }); }
    this.load();
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) { if (typeof msg === 'string') this.load().message(this.sock(ws), msg); }
  webSocketClose(ws) { this.load().close(this.sock(ws)); try { ws.close(); } catch { /* already closed */ } }
  webSocketError(ws) { this.load().close(this.sock(ws)); }
}

// The game master's room list: one for everyone, written by the rooms (RoomDO.onReport), read by /api/gm/rooms.
// Also the admin inbox: players' messages to the admin and the admin's answers (/chat).
export class RegistryDO extends DurableObject {
  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === '/chat') {                          // the admin inbox (server/chat.js)
      const inbox = (await this.ctx.storage.get('inbox')) || [];
      if (req.method === 'POST') { addInbox(inbox, await req.json().catch(() => null)); await this.ctx.storage.put('inbox', inbox); return new Response('ok'); }
      return Response.json({ msgs: inboxAfter(inbox, Number(u.searchParams.get('after')) || 0) });
    }
    const rooms = (await this.ctx.storage.get('rooms')) || {};
    if (req.method === 'POST') { applyReport(rooms, await req.json().catch(() => null)); await this.ctx.storage.put('rooms', rooms); return new Response('ok'); }
    applyReport(rooms, null);
    return new Response(JSON.stringify({ rooms: roomList(rooms) }), { headers: { 'content-type': 'application/json' } });
  }
}

export class BoardDO extends DurableObject {
  async fetch(req) {
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    const st = this.ctx.storage, path = new URL(req.url).pathname;
    const list = (await st.get('list')) || [];
    if (req.method === 'GET') return json({ top: top(list) });
    if (req.method === 'POST' && path === '/api/scores/start') {        // New game: the clock starts here
      const runs = (await st.get('runs')) || {}, run = startRun(runs);
      await st.put('runs', runs);
      return json({ run });
    }
    let body; try { body = await req.json(); } catch { return json({ error: 'json' }, 400); }
    if (req.method === 'DELETE') {
      if (!bearerOk(req, this.env.ADMIN_KEY)) return json({ error: 'no' }, 403);
      const r = removeScore(list, body); await st.put('list', r.list);
      return json({ removed: r.removed, top: top(r.list) });
    }
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    const runs = (await st.get('runs')) || {};
    const r = addScore(list, body, runs);
    await st.put('runs', runs);                                        // the ticket is used up either way
    if (r.error) return json(r, 400);
    await st.put('list', r.list);
    return json({ rank: r.rank, best: r.best, ms: r.ms, top: top(r.list) });
  }
}
