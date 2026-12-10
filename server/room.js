// One multiplayer room (one room code): the lobby, then a match. Runtime-agnostic: the Cloudflare Durable Object
// (server/worker.js) and the local dev server (tools/serve.mjs) both drive it with plain sockets ({ send, close }).
//
// What the server decides (so players can't disagree): who is in the room and who hosts, the mode and settings, the
// seeker vote, when the match starts and ends, hide-and-seek stages and the timer, who's a seeker and who's caught,
// which item was picked up first, and who is in which cupboard. Everything else (where you are, what you're doing,
// the NPCs, which the host's browser runs) is relayed between players as it comes.
//
// Messages are JSON objects with a type `t`. Client → server:
//   hi {name, create, mode, max}      first message; create=true makes the room (fails if it already exists)
//   set {name?, ready?, slot?}        your lobby entry
//   cfg {max}                         host, in the lobby (the mode is set at create and never changes)
//   vote {v}                          hide and seek seeker type: npc | players | both | infected
//   start                             host
//   s {...}                           your state (position etc.), relayed to everyone else as {t:'s', id, ...}
//   ev {...}                          an event for everyone else (sounds, effects), relayed with id
//   to {to, ...}                      a message for one player (e.g. a request to the host), relayed with from
//   npc {...}                         host only: the NPCs' state, relayed
//   items {list}                      host only, at the start of hide and seek: item spawns [{id, kind, x, y, z}]
//   claim {item}                      pick an item up: first one wins → claimed {item, id}
//   seeker {id}                       host only, during the courtyard pick: Mutty got this player first
//   catch {target}                    a seeker tagged a hider (the host also sends this for NPC catches, with by:'npc')
//   cup {id, in}                      get into / out of a cupboard (one per cupboard)
//   lobby                             host, after a match: everyone back to the lobby
//   ping {c}                          → pong {c, s} (server clock, for the match timer)
//   chat {text, to?: 'admin'}         room chat for everyone, or a message for the admin (server/chat.js)
//
// The game master (tools/gm.html, never linked from the game): hi {gm: <admin key>} joins as an invisible watcher
// (not a player, not counted) if the key matches the server's ADMIN_KEY. It gets everything players get, and sends
//   gm {to: id | null, k, ...}        a scare / message for one player (or everyone): relayed as gm {k, ...}
//   gm {to: id, k: 'kick'}            drops that player from the room
// Rooms also report a short summary (code, mode, names...) through room.onReport, for the game master's room list.
// Server → client: welcome, room (lobby snapshot), start, stage, caught, claimed, cup, end, host, left, err, plus the
// relays above.
import { GM_KINDS as GM, gmOut } from './gm.js';
import { chatText, chatOk } from './chat.js';

export const MODES = { friends: { max: 3 }, hide: { max: 12 } };
export const HIDE = { pick: 45, hide: 30, seek: 7 * 60, end: 14 };      // seconds per stage (pick is a fallback cap)
const SLOTS = 12;
const RELAY = new Set(['s', 'ev', 'to', 'npc', 'ping', 'chat']);   // relayed as they come; nothing to save


export class Room {
  constructor(code, clock = () => Date.now()) {
    this.code = code; this.now = clock;
    this.players = new Map();          // id -> player
    this.socks = new Map();            // sock -> id
    this.nextId = 1; this.hostId = null; this.created = false;
    this.settings = { mode: 'friends', max: 3 };
    this.phase = 'lobby';              // lobby | game
    this.game = null; this.timer = null;
    this.ghosts = new Set();           // game-master socks (invisible watchers)
    this.gmKey = null;                 // (key) => true if it's the admin key; set by the host (worker.js / serve.mjs)
  }
  get empty() { return this.players.size === 0; }

  // ------------------------------------------------------------------ connections
  open(sock) { this.socks.set(sock, null); }
  close(sock) {
    if (this.ghosts.delete(sock)) { this.socks.delete(sock); return; }
    const id = this.socks.get(sock); this.socks.delete(sock);
    if (id == null) return;
    const p = this.players.get(id); this.players.delete(id);
    this.bcast({ t: 'left', id, name: p?.name });
    if (this.empty) { this.stopTimer(); this.game = null; this.phase = 'lobby'; this.created = false; this.report(); this.toGhosts({ t: 'room', room: this.snapshot() }); return; }
    if (this.hostId === id) { this.hostId = [...this.players.keys()][0]; this.bcast({ t: 'host', id: this.hostId }); }
    if (this.game) this.onLeaveInGame(id);
    this.sendRoom(); this.onDirty?.();
  }
  message(sock, raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (this.ghosts.has(sock)) return this.ghostMessage(sock, m);
    const id = this.socks.get(sock);
    if (id == null) { if (m.t === 'hi') { if (m.gm != null) this.ghostHello(sock, m); else this.hello(sock, m); this.onDirty?.(); } return; }
    const p = this.players.get(id); if (!p) return;
    const fn = this[`on_${m.t}`]; if (fn) fn.call(this, p, m);
    if (!RELAY.has(m.t)) this.onDirty?.();
  }
  hello(sock, m) {
    const name = clean(m.name) || 'player';
    if (m.create) {
      if (this.created && this.players.size) return send(sock, { t: 'err', code: 'taken', msg: 'That room code is taken.' });
      this.created = true;
      const mode = MODES[m.mode] ? m.mode : 'friends';
      this.settings = { mode, max: clampMax(mode, m.max) };
    } else if (!this.created || !this.players.size) return send(sock, { t: 'err', code: 'nosuch', msg: 'No room with that code.' });
    if (this.players.size >= this.settings.max) return send(sock, { t: 'err', code: 'full', msg: 'That room is full.' });
    if (this.phase !== 'lobby') return send(sock, { t: 'err', code: 'started', msg: 'That match has already started.' });
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0; while (used.has(slot)) slot++;
    const id = this.nextId++;
    const p = { id, name, slot, ready: false, vote: null, sock, joined: this.now(), last: null };
    this.players.set(id, p); this.socks.set(sock, id);
    if (this.hostId == null || !this.players.has(this.hostId)) this.hostId = id;
    send(sock, { t: 'welcome', id, code: this.code, time: this.now(), room: this.snapshot() });
    // catch the newcomer up on where everyone is
    for (const q of this.players.values()) if (q !== p && q.last) send(sock, { ...q.last, t: 's', id: q.id });
    this.sendRoom();
  }

  // ------------------------------------------------------------------ sleeping (Cloudflare hibernation)
  // A quiet lobby gets put to sleep by Cloudflare (the free plan bills a room's time awake) and its memory is gone;
  // what it needs to wake up again is kept on each player's socket. persist() → [[sock, saved]] whenever something
  // changes (room.onDirty); restore([[sock, saved | null]]) rebuilds it. A match in progress never sleeps (the stage
  // timer keeps it awake) and if it's lost anyway, everyone is back in the lobby.
  persist() {
    const g = this.game, meta = { code: this.code, created: this.created, nextId: this.nextId, hostId: this.hostId, settings: this.settings,
      friends: g?.mode === 'friends' ? { seed: g.seed } : null };
    return [...this.players.values()].map((p) => [p.sock, { meta, p: { id: p.id, name: p.name, slot: p.slot, ready: p.ready, vote: p.vote, joined: p.joined } }])
      .concat([...this.ghosts].map((g) => [g, { gm: true }]));
  }
  restore(entries) {
    for (const [sock, saved] of entries) {
      this.socks.set(sock, null);
      if (saved?.gm) { this.ghosts.add(sock); continue; }
      if (!saved?.p) continue;
      const { meta, p } = saved;
      Object.assign(this, { created: meta.created, nextId: Math.max(this.nextId, meta.nextId), hostId: meta.hostId, settings: meta.settings });
      if (meta.friends && !this.game) { this.game = { mode: 'friends', seed: meta.friends.seed }; this.phase = 'game'; }
      this.players.set(p.id, { ...p, sock, last: null }); this.socks.set(sock, p.id);
    }
    if (this.players.size && !this.players.has(this.hostId)) this.hostId = [...this.players.keys()][0];
  }

  // ------------------------------------------------------------------ lobby
  snapshot() {
    return {
      code: this.code, hostId: this.hostId, phase: this.phase, settings: this.settings,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, slot: p.slot, ready: p.ready, vote: p.vote })),
      votes: this.tally(),
    };
  }
  sendRoom() { this.bcast({ t: 'room', room: this.snapshot() }); this.report(); }
  // a short summary for the game master's room list (nothing else uses it)
  report() {
    const g = this.game;
    this.onReport?.(this.empty ? { code: this.code, gone: true } : {
      code: this.code, mode: this.settings.mode, max: this.settings.max, phase: this.phase, stage: g?.stage || null,
      players: [...this.players.values()].map((p) => p.name), host: this.players.get(this.hostId)?.name || null, at: this.now(),
    });
  }
  tally() { const v = { npc: 0, players: 0, both: 0, infected: 0 }; for (const p of this.players.values()) if (v[p.vote] != null) v[p.vote]++; return v; }
  on_set(p, m) {
    if (this.phase !== 'lobby') return;
    if (m.name != null) p.name = clean(m.name) || p.name;
    if (m.ready != null) p.ready = !!m.ready;
    if (Number.isInteger(m.slot) && m.slot >= 0 && m.slot < SLOTS && ![...this.players.values()].some((q) => q !== p && q.slot === m.slot)) p.slot = m.slot;
    this.sendRoom();
  }
  on_cfg(p, m) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    // the game mode is fixed when the room is made (create → pick a mode); only the player count changes
    if (m.max != null) this.settings.max = Math.max(this.players.size, clampMax(this.settings.mode, m.max));
    this.settings.max = Math.max(this.settings.max, this.players.size);
    this.sendRoom();
  }
  on_vote(p, m) { if (this.phase === 'lobby' && ['npc', 'players', 'both', 'infected'].includes(m.v)) { p.vote = p.vote === m.v ? null : m.v; this.sendRoom(); } }
  on_start(p) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    if (this.settings.mode === 'friends' && this.players.size > MODES.friends.max) return send(p.sock, { t: 'err', code: 'toomany', msg: 'Story mode is up to 3 players.' });
    this.phase = 'game';
    const seed = Math.floor(Math.random() * 2 ** 31);
    const roster = [...this.players.values()].map((q) => ({ id: q.id, name: q.name, slot: q.slot }));
    if (this.settings.mode === 'hide') {
      const seekerType = this.pickSeekerType();
      this.game = { mode: 'hide', seekerType, seed, stage: null, endsAt: 0, seekers: new Set(), caught: new Set(), items: new Map(), cups: new Map(), want: this.players.size >= 7 && seekerType !== 'npc' && seekerType !== 'infected' ? 2 : 1, catches: [] };
      this.bcast({ t: 'start', mode: 'hide', seed, seekerType, roster, hostId: this.hostId });
      this.toStage(seekerType === 'players' || seekerType === 'both' ? 'pick' : 'hide');
      this.startTimer();
    } else {
      this.game = { mode: 'friends', seed };
      this.bcast({ t: 'start', mode: 'friends', seed, roster, hostId: this.hostId });
    }
    for (const q of this.players.values()) q.ready = false;
    this.report();
  }
  pickSeekerType() {
    const v = this.tally(), top = Math.max(...Object.values(v));
    if (top === 0) return 'both';
    const tied = Object.keys(v).filter((k) => v[k] === top);
    return tied[Math.floor(Math.random() * tied.length)];
  }
  on_lobby(p) {
    if (p.id !== this.hostId || this.phase !== 'game') return;
    this.backToLobby();
  }
  backToLobby() {
    this.stopTimer(); this.game = null; this.phase = 'lobby';
    for (const q of this.players.values()) { q.ready = false; q.last = null; }
    this.bcast({ t: 'lobby' }); this.sendRoom();
  }

  // ------------------------------------------------------------------ relays
  on_s(p, m) { m.id = p.id; p.last = m; this.bcast(m, p); }
  on_ev(p, m) { m.id = p.id; this.bcast(m, p); }
  on_to(p, m) { const q = this.players.get(m.to); if (q) { m.from = p.id; send(q.sock, m); } }
  on_npc(p, m) { if (p.id === this.hostId) this.bcast(m, p); }
  on_ping(p, m) { send(p.sock, { t: 'pong', c: m.c, s: this.now() }); }

  // ------------------------------------------------------------------ hide and seek
  get hiding() { const g = this.game; return g?.mode === 'hide' ? g : null; }
  role(id) { const g = this.hiding; if (!g) return null; return g.seekers.has(id) ? 'seeker' : g.caught.has(id) ? 'caught' : 'hider'; }
  toStage(stage) {
    const g = this.hiding; if (!g) return;
    g.stage = stage; g.endsAt = this.now() + HIDE[stage] * 1000;
    this.bcast({ t: 'stage', stage, endsAt: g.endsAt, seekers: [...g.seekers], caught: [...g.caught], seekerType: g.seekerType });
    this.report();
  }
  startTimer() { this.stopTimer(); this.timer = setInterval(() => this.tick(), 500); }
  stopTimer() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  tick() {
    const g = this.hiding; if (!g || this.now() < g.endsAt) return;
    if (g.stage === 'pick') {                    // Mutty didn't get anyone in time: pick at random
      const pool = [...this.players.keys()].filter((id) => !g.seekers.has(id));
      while (g.seekers.size < g.want && pool.length) g.seekers.add(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      this.toStage('hide');
    } else if (g.stage === 'hide') this.toStage('seek');
    else if (g.stage === 'seek') this.finish('hiders');
    else if (g.stage === 'end') this.backToLobby();
  }
  on_items(p, m) {
    const g = this.hiding; if (!g || p.id !== this.hostId || !Array.isArray(m.list)) return;
    g.items = new Map(m.list.slice(0, 200).map((it) => [it.id, { ...it, by: null }]));
    this.bcast({ t: 'items', list: [...g.items.values()] }, p);
  }
  on_claim(p, m) {
    const g = this.hiding; const it = g?.items.get(m.item);
    if (!it || it.by != null || this.role(p.id) === 'caught') return;
    it.by = p.id; this.bcast({ t: 'claimed', item: it.id, id: p.id });
  }
  on_seeker(p, m) {
    const g = this.hiding; if (!g || g.stage !== 'pick' || p.id !== this.hostId || !this.players.has(m.id) || g.seekers.has(m.id)) return;
    g.seekers.add(m.id);
    this.bcast({ t: 'picked', id: m.id });
    if (g.seekers.size >= g.want || g.seekers.size >= this.players.size - 1) this.toStage('hide');
  }
  on_catch(p, m) {
    const g = this.hiding; if (!g || g.stage !== 'seek') return;
    const target = m.target, byNpc = m.by === 'npc';
    if (!this.players.has(target) || this.role(target) !== 'hider') return;
    if (byNpc ? p.id !== this.hostId || g.seekerType === 'players' : this.role(p.id) !== 'seeker') return;
    this.catchPlayer(target, byNpc ? 'npc' : p.id);
  }
  catchPlayer(target, by) {
    const g = this.hiding;
    for (const [cup, who] of g.cups) if (who === target) { g.cups.delete(cup); this.bcast({ t: 'cup', id: cup, who: null }); }
    if (g.seekerType === 'infected') g.seekers.add(target); else g.caught.add(target);
    g.catches.push({ target, by, at: g.endsAt - this.now() });
    this.bcast({ t: 'caught', id: target, by, infected: g.seekerType === 'infected', seekers: [...g.seekers], caught: [...g.caught] });
    if (this.hidersLeft() === 0) this.finish('seekers');
  }
  hidersLeft() { let n = 0; for (const id of this.players.keys()) if (this.role(id) === 'hider') n++; return n; }
  on_cup(p, m) {
    const g = this.hiding; if (!g || typeof m.id !== 'string') return;
    const who = g.cups.get(m.id);
    if (m.in) {
      if (this.role(p.id) !== 'hider' || (who != null && who !== p.id)) return send(p.sock, { t: 'cup', id: m.id, who: who ?? null, denied: true });
      for (const [cup, w] of g.cups) if (w === p.id && cup !== m.id) { g.cups.delete(cup); this.bcast({ t: 'cup', id: cup, who: null }); }
      g.cups.set(m.id, p.id); this.bcast({ t: 'cup', id: m.id, who: p.id });
    } else if (who === p.id) { g.cups.delete(m.id); this.bcast({ t: 'cup', id: m.id, who: null }); }
  }
  finish(winner) {
    const g = this.hiding; if (!g || g.stage === 'end') return;
    const survivors = [...this.players.keys()].filter((id) => this.role(id) === 'hider');
    this.bcast({ t: 'end', winner, survivors, seekers: [...g.seekers], caught: [...g.caught], catches: g.catches });
    this.toStage('end');
  }
  onLeaveInGame(id) {
    const g = this.hiding; if (!g) return;
    for (const [cup, who] of g.cups) if (who === id) { g.cups.delete(cup); this.bcast({ t: 'cup', id: cup, who: null }); }
    g.seekers.delete(id); g.caught.delete(id);
    if (g.stage === 'seek' || g.stage === 'hide') {
      const seekersLeft = g.seekers.size > 0 || g.seekerType === 'npc' || g.seekerType === 'both' || g.seekerType === 'infected';
      if (!seekersLeft) this.finish('hiders');
      else if (this.hidersLeft() === 0) this.finish('seekers');
    }
  }

  // ------------------------------------------------------------------ the game master (see the top)
  ghostHello(sock, m) {
    if (typeof m.gm !== 'string' || !this.gmKey?.(m.gm)) { send(sock, { t: 'err', code: 'denied', msg: 'Wrong key.' }); try { sock.close(); } catch {} return; }
    if (!this.created || !this.players.size) { send(sock, { t: 'err', code: 'nosuch', msg: 'No room with that code.' }); try { sock.close(); } catch {} return; }
    this.ghosts.add(sock);
    const g = this.game;
    send(sock, { t: 'welcome', gm: true, code: this.code, time: this.now(), room: this.snapshot(),
      game: g && { mode: g.mode, stage: g.stage || null, endsAt: g.endsAt || 0, seekerType: g.seekerType || null, seekers: g.seekers ? [...g.seekers] : [], caught: g.caught ? [...g.caught] : [] } });
    for (const q of this.players.values()) if (q.last) send(sock, { ...q.last, t: 's', id: q.id });
  }
  ghostMessage(sock, m) {
    if (m.t === 'ping') return send(sock, { t: 'pong', c: m.c, s: this.now() });
    if (m.t !== 'gm' || !GM.has(m.k)) return;
    const target = m.to == null ? null : this.players.get(m.to);
    if (m.to != null && !target) return send(sock, { t: 'gmack', k: m.k, ok: false, msg: 'not in the room' });
    if (m.k === 'kick') {
      if (!target) return;
      send(target.sock, { t: 'gm', k: 'kick' }); this.close(target.sock); try { target.sock.close(); } catch {}
      return send(sock, { t: 'gmack', k: m.k, ok: true });
    }
    const out = gmOut(m);        // only the fields a trick uses, trimmed
    if (target) safeSend(target.sock, JSON.stringify(out)); else this.bcast(out);
    send(sock, { t: 'gmack', k: m.k, ok: true });
  }
  toGhosts(m) { const s = JSON.stringify(m); for (const g of this.ghosts) safeSend(g, s); }

  // chat: everyone in the room sees it (the sender too, as the echo), or it goes to the admin's inbox (onAdmin)
  on_chat(p, m) {
    const text = chatText(m.text); if (!text) return;
    if (!chatOk(p, this.now())) return send(p.sock, { t: 'chat', sys: true, text: 'slow down a bit' });
    if (m.to === 'admin') {
      this.onAdmin?.({ name: p.name, where: this.code, id: p.id, text });
      this.toGhosts({ t: 'chat', toAdmin: true, id: p.id, name: p.name, text });
      return send(p.sock, { t: 'chat', sys: true, text: `to the admin: ${text}` });
    }
    this.bcast({ t: 'chat', id: p.id, name: p.name, slot: p.slot, text });
  }
  // the admin answering (tools/gm.html → /api/gm/reply): one player, or everyone (id null). false: nobody to get it
  adminSay(id, text) {
    text = chatText(text); if (!text) return false;
    const out = { t: 'chat', admin: true, text };
    if (id == null) { if (!this.players.size) return false; this.bcast(out); return true; }
    const p = this.players.get(Number(id)); if (!p) return false;
    send(p.sock, out); return true;
  }

  // ------------------------------------------------------------------ send
  // players (except one), and any game master watching
  bcast(m, except = null) { const s = JSON.stringify(m); for (const p of this.players.values()) if (p !== except) safeSend(p.sock, s); for (const g of this.ghosts) safeSend(g, s); }
}
function send(sock, m) { safeSend(sock, JSON.stringify(m)); }
function safeSend(sock, s) { try { sock.send(s); } catch { /* closed */ } }
function clean(s) { return String(s ?? '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 16); }
function clampMax(mode, n) { const cap = MODES[mode]?.max ?? 3; return Math.max(1, Math.min(cap, Math.floor(Number(n) || cap))); }
