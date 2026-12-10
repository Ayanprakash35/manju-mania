// Single player, seen by the game master (server/solo.js, tools/gm.html). While you play a single-player game this
// keeps one quiet connection open (a keep-alive every 25 s, answered without waking the server). Only while a game
// master is watching does it send where you are and where the NPCs are, a few times a second. Their tricks arrive as
// gm messages and play through src/mp/haunt.js, same as in multiplayer.
import { getName } from '../profile.js';

export class SoloLink {
  // o: { camera, feet() → Vector3, npcs() → [{k, v, p}], onGm(m), onChat(m) }
  constructor(o) {
    this.o = o; this.ws = null; this.watch = false; this.retryT = 0; this.backoff = 3;
    this.sentT = 0; this.lastKey = ''; this.pingT = null; this.dir = o.camera.position.clone();
  }
  // every frame: connected while you're playing single player, closed otherwise
  update(dt, playing) {
    if (!playing) { if (this.ws) this.stop(); this.retryT = 0; return; }
    if (!this.ws) { this.retryT -= dt; if (this.retryT <= 0) this.start(); return; }
    if (!this.watch || this.ws.readyState !== 1) return;
    const now = performance.now(); if (now - this.sentT < 250) return;           // 4 a second at most, only when watched
    const f = this.o.feet(), d = this.o.camera.getWorldDirection(this.dir), r = (v) => Math.round(v * 10) / 10;
    const s = { t: 's', p: [r(f.x), r(f.y), r(f.z)], yaw: Math.round(Math.atan2(d.x, d.z) * 20) / 20, n: this.o.npcs?.() || [] };
    const key = JSON.stringify(s); if (key === this.lastKey && now - this.sentT < 2000) return;
    this.sentT = now; this.lastKey = key; this.ws.send(key);
  }
  start() {
    let ws;
    try { ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/solo`); } catch { this.retry(); return; }
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hi', solo: true, name: getName() }));
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') { this.watch = !!m.watch; this.backoff = 3; this.lastKey = ''; }
      if (m.t === 'watch') { this.watch = !!m.on; this.lastKey = ''; }
      if (m.t === 'gm') this.o.onGm?.(m);
      if (m.t === 'chat') this.o.onChat?.(m);              // the admin answering, or a note (src/chat.js)
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.watch = false; clearInterval(this.pingT); this.retry(); } };
    clearInterval(this.pingT); this.pingT = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 25000);
  }
  // a message for the admin (src/chat.js); false: not connected
  chat(text) { if (this.ws?.readyState !== 1) return false; this.ws.send(JSON.stringify({ t: 'chat', text })); return true; }
  retry() { this.retryT = this.backoff; this.backoff = Math.min(120, this.backoff * 2); }   // server down: try again, less and less often
  stop() {
    clearInterval(this.pingT); this.watch = false;
    if (this.ws) { const ws = this.ws; this.ws = null; ws.onclose = null; try { ws.close(); } catch {} }
  }
}
