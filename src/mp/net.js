// The connection to a multiplayer room (server/room.js), over one WebSocket on the same host the game is served
// from: /ws/<CODE>. Message types are documented in server/room.js.
//
//   const net = new Net();
//   net.on('room', (m) => ...); net.on('s', (m) => ...);      // any message type, or '*' for all, 'close' when it drops
//   await net.create(name, mode, max)  /  await net.join(code, name)
//   net.send({ t: 'set', ready: true });  net.state({...})      // state is throttled to 15 Hz
//   net.serverNow()                                             // the server's clock (ms), for the match timer
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';               // no I/O/0/1, so codes read out loud cleanly
export const newCode = (n = 4) => Array.from({ length: n }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
export const validCode = (c) => /^[A-HJ-NP-Z2-9]{4,6}$/.test(String(c).toUpperCase());

export class Net {
  constructor() {
    this.ws = null; this.handlers = new Map(); this.id = null; this.code = null; this.room = null;
    this.offset = 0; this.rtt = 0; this.lastState = 0; this.pingT = null;
  }
  get connected() { return this.ws?.readyState === 1 && this.id != null; }
  get isHost() { return this.room?.hostId === this.id; }
  on(t, fn) { if (!this.handlers.has(t)) this.handlers.set(t, new Set()); this.handlers.get(t).add(fn); return () => this.handlers.get(t).delete(fn); }
  emit(t, m) { for (const fn of this.handlers.get(t) || []) fn(m); for (const fn of this.handlers.get('*') || []) fn(m); }

  // create a room: tries a few codes in case one is taken
  async create(name, mode, max) {
    for (let i = 0; i < 6; i++) {
      try { return await this.connect(newCode(), { t: 'hi', name, create: true, mode, max }); }
      catch (e) { if (e.code !== 'taken') throw e; }
    }
    throw Object.assign(new Error('Could not find a free room code. Try again.'), { code: 'taken' });
  }
  join(code, name) { return this.connect(String(code).toUpperCase().trim(), { t: 'hi', name }); }

  connect(code, hello) {
    this.close();
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      let ws;
      try { ws = new WebSocket(`${proto}://${location.host}/ws/${code}`); } catch (e) { reject(e); return; }
      this.ws = ws; let settled = false;
      const fail = (err) => { if (!settled) { settled = true; reject(err); } };
      const timer = setTimeout(() => { fail(Object.assign(new Error('The server didn\'t answer.'), { code: 'timeout' })); ws.close(); }, 8000);
      ws.onopen = () => ws.send(JSON.stringify(hello));
      ws.onerror = () => fail(Object.assign(new Error('Couldn\'t reach the multiplayer server.'), { code: 'net' }));
      ws.onclose = () => {
        clearTimeout(timer); clearInterval(this.pingT);
        fail(Object.assign(new Error('Connection closed.'), { code: 'closed' }));
        if (this.ws === ws) { const was = this.id != null; this.ws = null; this.id = null; if (was) this.emit('close', { t: 'close' }); }
      };
      ws.onmessage = (e) => {
        if (e.data === 'pong') return;
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'err' && !settled) { clearTimeout(timer); ws.onclose = null; ws.close(); this.ws = null; fail(Object.assign(new Error(m.msg), { code: m.code })); return; }
        if (m.t === 'welcome') {
          clearTimeout(timer); settled = true;
          this.id = m.id; this.code = m.code; this.room = m.room; this.offset = m.time - Date.now();
          // keep-alive every 25 s: in the lobby a bare 'ping' that Cloudflare answers without waking the room (it may
          // sleep, which is free); in a match a timed one that also keeps the clock in step
          this.ping(); clearInterval(this.pingT); this.pingT = setInterval(() => { if (this.inMatch) this.ping(); else if (this.ws?.readyState === 1) this.ws.send('ping'); }, 25000);
          resolve(m);
        }
        if (m.t === 'room') this.room = m.room;
        if (m.t === 'start') { this.inMatch = true; this.ping(); }
        if (m.t === 'lobby') this.inMatch = false;
        if (m.t === 'host' && this.room) this.room.hostId = m.id;
        if (m.t === 'pong') { const now = Date.now(); this.rtt = now - m.c; this.offset = m.s + this.rtt / 2 - now; }
        this.emit(m.t, m);
      };
    });
  }
  ping() { this.send({ t: 'ping', c: Date.now() }); }
  serverNow() { return Date.now() + this.offset; }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  // your position etc.: at most 10 times a second, and only when something changed (once a second if you're standing
  // still), since every message counts against the Cloudflare free plan's daily requests
  state(s, force = false) {
    const now = performance.now();
    if (!force && now - this.lastState < 100) return;
    const key = JSON.stringify(s);
    if (!force && key === this.lastKey && now - this.lastState < 1000) return;
    this.lastState = now; this.lastKey = key; this.send({ t: 's', ...s });
  }
  close() {
    clearInterval(this.pingT);
    if (this.ws) { const ws = this.ws; this.ws = null; ws.onclose = null; try { ws.close(); } catch {} }
    this.id = null; this.room = null; this.code = null; this.inMatch = false; this.lastKey = null;
  }
}
