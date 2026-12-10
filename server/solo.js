// Single-player games, for the game master (tools/gm.html). One hub for everyone, on /solo.
//
// A single-player game connects when you start playing and sends nothing but a keep-alive ('ping', which Cloudflare
// answers without waking the hub) until a game master is watching: then the hub tells every game {t:'watch', on:true}
// and they send where they are (src/mp/solo.js) until the last game master leaves. So it costs next to nothing.
//
// Player → hub:  hi {solo:true, name}  ·  s {p, yaw, fl}  ·  set {name}  ·  chat {text} (to the admin, server/chat.js)
// Hub → player:  welcome {id, watch}  ·  watch {on}  ·  gm {k, ...} (a trick, src/mp/haunt.js)  ·  chat {admin|sys, text}
// Game master:   hi {gm: key} → players {list}; then join / s / left as they happen; sends gm {to, k, ...}
import { GM_KINDS, gmOut } from './gm.js';
import { chatText, chatOk } from './chat.js';

const MAX = 500;

export class Solo {
  constructor(clock = () => Date.now()) {
    this.now = clock; this.players = new Map(); this.ghosts = new Set(); this.nextId = 1; this.gmKey = null;
  }
  open() {}
  close(sock) {
    if (this.ghosts.delete(sock)) { if (!this.ghosts.size) this.bcast({ t: 'watch', on: false }); this.onDirty?.(); return; }
    const p = this.players.get(sock); if (!p) return;
    this.players.delete(sock); this.toGhosts({ t: 'left', id: p.id });
  }
  message(sock, raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (this.ghosts.has(sock)) return this.ghostMessage(sock, m);
    const p = this.players.get(sock);
    if (!p) { if (m.t === 'hi') this.hello(sock, m); return; }
    if (m.t === 's' && Array.isArray(m.p)) { p.last = { p: m.p.slice(0, 3).map(Number), yaw: Number(m.yaw) || 0 }; if (this.ghosts.size) this.toGhosts({ t: 's', id: p.id, ...p.last }); }
    if (m.t === 'chat') {                                 // single player: chat only goes to the admin
      const text = chatText(m.text); if (!text) return;
      if (!chatOk(p, this.now())) return send(sock, { t: 'chat', sys: true, text: 'slow down a bit' });
      this.onAdmin?.({ name: p.name, where: 'solo', id: p.id, text });
      this.toGhosts({ t: 'chat', toAdmin: true, id: p.id, name: p.name, text });
      return send(sock, { t: 'chat', sys: true, text: `to the admin: ${text}` });
    }
    if (m.t === 'set' && m.name != null) { p.name = clean(m.name) || p.name; this.toGhosts({ t: 'join', p: this.info(p) }); this.onDirty?.(); }
  }
  hello(sock, m) {
    if (m.gm != null) {
      if (typeof m.gm !== 'string' || !this.gmKey?.(m.gm)) { send(sock, { t: 'err', code: 'denied', msg: 'Wrong key.' }); try { sock.close(); } catch {} return; }
      const first = !this.ghosts.size; this.ghosts.add(sock);
      send(sock, { t: 'players', list: [...this.players.values()].map((p) => this.info(p)) });
      if (first) this.bcastPlayers({ t: 'watch', on: true });
      this.onDirty?.(); return;
    }
    if (this.players.size >= MAX) { try { sock.close(); } catch {} return; }
    const p = { id: this.nextId++, name: clean(m.name) || 'someone', joined: this.now(), last: null, sock };
    this.players.set(sock, p);
    send(sock, { t: 'welcome', id: p.id, watch: this.ghosts.size > 0 });
    this.toGhosts({ t: 'join', p: this.info(p) });
    this.onDirty?.();
  }
  // the admin answering one single-player game (tools/gm.html → /api/gm/reply). false: not playing any more
  adminSay(id, text) {
    text = chatText(text); if (!text) return false;
    const p = [...this.players.values()].find((q) => q.id === Number(id)); if (!p) return false;
    send(p.sock, { t: 'chat', admin: true, text }); return true;
  }
  info(p) { return { id: p.id, name: p.name, joined: p.joined, ...(p.last || {}) }; }
  ghostMessage(sock, m) {
    if (m.t !== 'gm' || !GM_KINDS.has(m.k) || m.k === 'kick') return;
    const targets = m.to == null ? [...this.players.values()] : [...this.players.values()].filter((p) => p.id === m.to);
    if (!targets.length) return send(sock, { t: 'gmack', k: m.k, ok: false, msg: 'not playing any more' });
    const s = JSON.stringify(gmOut(m)); for (const p of targets) safeSend(p.sock, s);
    send(sock, { t: 'gmack', k: m.k, ok: true });
  }

  // sleeping (Cloudflare hibernation): what each socket was, so the hub can wake up without it
  persist() {
    return [...[...this.players.values()].map((p) => [p.sock, { solo: { id: p.id, name: p.name, joined: p.joined } }]), ...[...this.ghosts].map((g) => [g, { gm: true }])];
  }
  restore(entries) {
    for (const [sock, saved] of entries) {
      if (saved?.gm) this.ghosts.add(sock);
      else if (saved?.solo) { this.players.set(sock, { ...saved.solo, last: null, sock }); this.nextId = Math.max(this.nextId, saved.solo.id + 1); }
    }
  }

  bcastPlayers(m) { const s = JSON.stringify(m); for (const p of this.players.values()) safeSend(p.sock, s); }
  bcast(m) { this.bcastPlayers(m); }
  toGhosts(m) { const s = JSON.stringify(m); for (const g of this.ghosts) safeSend(g, s); }
}
function send(sock, m) { safeSend(sock, JSON.stringify(m)); }
function safeSend(sock, s) { try { sock.send(s); } catch { /* closed */ } }
function clean(s) { return String(s ?? '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 16); }
