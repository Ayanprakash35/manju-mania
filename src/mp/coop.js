// Friends (multiplayer story mode): one story for the whole room instead of everyone playing their own.
//   - the same building: the items are scattered from the match seed, so they're in the same rooms for everyone
//   - shared progress: an item one of you picks up, everyone has (the laptop's map, the tablet's Find My...); a light
//     switch one of you turns on is on for everyone; when the last one clicks, everyone's finale starts together
//   - shared NPCs: the host's game runs Manju, Mutty and Zoya for everyone and each one goes after whoever is
//     closest (room 15 and a shut cubicle still hide you). Everyone else sees them where the host's game has them.
//     When one of them gets someone else, the host tells that player's game (caught / bitten).
//   - a music player or food you throw and the clunk of a switch: sent to the host, whose NPCs react
//   - lives are your own; at zero you're back up with full lives (the room keeps going), not sent to the title
//   - the finale (the chase, the courtyard, your bed) plays in each game on its own, NPCs too
// Messages (relayed by the room, server/room.js; it sets m.id to the sender): ev {k: 'item' | 'switch' | 'lure' |
// 'alarm'}, to {to, k: 'coopHit', by}, npc {l} (host only).
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clipOf = (n) => (n.actions ? Object.keys(n.actions).find((k) => n.actions[k] === n.cur) || '' : '');

export class Coop {
  // o: { mp, story, finale, chars() → { manju, mutty, zoya }, caught(by), damage(n, by), me() → your ctx for the NPCs or null }
  constructor(o) {
    this.o = o; this.mp = o.mp; this.net = o.mp.net; this.on = false;
    this.got = new Set(); this.sw = new Set(); this.npcState = null; this.curTarget = null; this.quiet = false;
    const S = o.story;
    // the story's own calls, wrapped: what happens in your game goes to the others
    const lure = S.lure.bind(S), alarm = S.alarm.bind(S), fin = S.finishIntro.bind(S);
    S.lure = (p, range, secs, done) => { if (this.shared && !this.host && !this.quiet) this.net.send({ t: 'ev', k: 'lure', p: [p.x, p.y, p.z], range, secs }); return lure(p, range, secs, done); };
    S.alarm = (p, range) => { if (this.shared && !this.host && !this.quiet) this.net.send({ t: 'ev', k: 'alarm', p: [p.x, p.y, p.z], range }); return alarm(p, range); };
    S.finishIntro = (...a) => { const r = fin(...a); if (this.active) this.catchUp(); return r; };
    S.onCollect = (id) => { if (this.active && !this.quiet) { this.got.add(id); this.net.send({ t: 'ev', k: 'item', item: id }); } };
    S.onSwitch = (i) => { if (this.active && !this.quiet) { this.sw.add(i); this.net.send({ t: 'ev', k: 'switch', i }); } };
    this.net.on('ev', (m) => this.onEv(m));
    this.net.on('npc', (m) => { if (this.active && !this.host) this.npcState = m.l; });
    this.net.on('to', (m) => {
      if (!this.active || m.k !== 'coopHit') return;
      if (m.by === 'mutty') this.o.damage(1, 'mutty'); else this.o.caught(m.by || 'manju');
    });
  }
  get active() { return this.on && this.mp.inMatch; }
  get host() { return this.mp.isHost; }
  // the NPCs are shared until your finale; from then on your game runs its own
  get shared() { return this.active && !this.o.finale.active; }
  get others() { return this.mp.peers.list.size; }

  begin(match) {
    this.on = match?.mode === 'friends';
    this.got.clear(); this.sw.clear(); this.npcState = null; this.curTarget = null;
    this.o.story.rand = this.on ? mulberry(match.seed || 1) : null;        // the same item spots for everyone
  }
  reset() { this.on = false; this.got.clear(); this.sw.clear(); this.npcState = null; this.o.story.rand = null; }
  who(id) { return this.mp.peers.get(id)?.name || 'someone'; }

  onEv(m) {
    if (!this.active) return;
    const S = this.o.story;
    if (m.k === 'item') { this.got.add(m.item); if (S.phase === 'items' || S.phase === 'lights') this.give(m.item, this.who(m.id)); }
    else if (m.k === 'switch') { this.sw.add(m.i); if (S.phase === 'lights') this.flip(m.i, this.who(m.id)); }
    else if (m.k === 'lure' && this.host && this.shared) { this.quiet = true; S.lure(V(...m.p), m.range, m.secs); this.quiet = false; }
    else if (m.k === 'alarm' && this.host && this.shared) { this.quiet = true; S.alarm(V(...m.p), m.range); this.quiet = false; }
  }
  give(id, by) { const S = this.o.story; if (S.have[id]) return; this.quiet = true; S.collect(id, by); this.quiet = false; }
  flip(i, by) { const S = this.o.story; const sw = S.switches[i]; if (!sw || sw.on) return; this.quiet = true; S.flipSwitch(sw, by); this.quiet = false; }
  // after your intro: everything the others already did
  catchUp() {
    for (const id of this.got) this.give(id, null);
    if (this.o.story.phase === 'lights') for (const i of this.sw) this.flip(i, null);
  }

  // ------------------------------------------------------------------ the NPCs (host: run them; everyone else: copy them)
  // targets: you (if you can be hunted) and everyone else, from what their games send (src/main.js adds safe / hid / busy)
  targets(me) {
    const t = [];
    if (me) t.push({ id: this.mp.id, ctx: me });
    for (const p of this.mp.peers.list.values()) {
      const m = p.buf[p.buf.length - 1]?.m; if (!m || m.busy || m.act === 'caught') continue;
      const feet = V(...m.p), eye = feet.clone().setY(feet.y + (m.cr ? 1.1 : 1.6));
      const camDir = V(Math.sin(m.yaw) * Math.cos(m.pi || 0), -Math.sin(m.pi || 0), Math.cos(m.yaw) * Math.cos(m.pi || 0));
      t.push({ id: p.id, ctx: { feet, eyePos: eye, camDir, torchOn: !!m.tr, torchI: m.tr ? 6 : 0, noise: m.safe ? 0 : Math.max(m.sp > 4.5 ? 12 : m.sp > 0.5 && !m.cr ? 4 : 0, m.nz || 0), crouch: !!m.cr, hidden: !!(m.hid || m.safe), inRoom: !!m.safe, safe: !!m.safe, lit: this.o.story.lit } });
    }
    return t;
  }
  // each NPC on the one closest to it (a floor between counts as far); returns false if nobody can be hunted
  run(dt, list, me) {
    const targets = this.targets(me); if (!targets.length) return false;
    for (const [n, fn] of list) {
      const np = n.pos || n.root?.position;
      let best = targets[0], bd = Infinity;
      if (np) for (const t of targets) { const d = np.distanceTo(t.ctx.feet) + Math.abs(np.y - t.ctx.feet.y) * 4 + (t.ctx.safe ? 30 : 0); if (d < bd) { bd = d; best = t; } }
      this.curTarget = best.id;
      fn(best.ctx);
    }
    this.curTarget = null;
    return true;
  }
  // a hit on the player the NPC was after: yours (false: handle it here) or someone else's (sent to their game)
  remoteHit(by) {
    if (!this.shared || !this.host || this.curTarget == null || this.curTarget === this.mp.id) return false;
    this.net.send({ t: 'to', to: this.curTarget, k: 'coopHit', by });
    const { manju } = this.o.chars();
    // he got them: like after a catch in your own game, he turns up somewhere far off a moment later
    if (by === 'manju') setTimeout(() => { if (manju.state === 'catch') { manju.alert = 0; if (!manju.spawnFar?.(manju.pos.clone())) manju.setState?.('roam'); } }, 1400);
    return true;
  }
  sendNpcs() {
    if (!this.shared || !this.host) return;
    const now = performance.now(); if (now - (this._npcT || 0) < 120) return;
    const C = this.o.chars(), l = [];
    for (const [k, n] of Object.entries({ manju: C.manju, mutty: C.mutty, zoya: C.zoya })) {
      if (!n.root) continue;
      const v = n.state !== 'off' && !!n.ready && !!n.root.visible;
      l.push({ k, v, s: n.state, a: Math.round((n.alert || 0) * 100) / 100, p: [n.root.position.x, n.root.position.y, n.root.position.z].map((x) => Math.round(x * 100) / 100), y: Math.round(n.root.rotation.y * 100) / 100, c: clipOf(n) });
    }
    const key = JSON.stringify(l); if (key === this._npcKey && now - this._npcT < 1000) return;
    this._npcT = now; this._npcKey = key; this.net.send({ t: 'npc', l });
  }
  applyNpcs(dt) {
    const C = this.o.chars();
    for (const e of this.npcState || []) {
      const n = C[e.k]; if (!n?.root) continue;
      n.state = e.v ? 'mp' : 'off'; n.mpState = e.s; n.alert = e.v ? e.a || 0 : 0;
      n.root.visible = e.v;
      if (!e.v) continue;
      n.root.traverse((o) => { if (o.isSkinnedMesh) o.visible = true; });
      const p = V(...e.p);
      if (p.distanceTo(n.root.position) > 4) n.root.position.copy(p); else n.root.position.lerp(p, Math.min(1, dt * 10));
      let dy = e.y - n.root.rotation.y; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      n.root.rotation.y += dy * Math.min(1, dt * 10);
      n.pos?.copy(n.root.position);
      if (e.c && clipOf(n) !== e.c) n.play(e.c, 0.2);
      n.mixer?.update(dt);
    }
  }
}
