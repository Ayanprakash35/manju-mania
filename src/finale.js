// The finale: what happens when the last corridor light comes on.
//
//   chase    Manju comes for you at once and does not stop: he knows where you are, gets faster every second, and
//            room 15, the cubicles and the dark don't help. He always gets you (a hard limit makes sure of it).
//   capture  his face, then black: he drags you down and throws you into the main courtyard.
//   arena    floodlights clunk on, Komynini throws you a gun from the window, and you fight them one at a time like
//            bosses: Mutty, then Dr Zoya, then Manju. You can't leave the courtyard until they're all down or you are.
//            Dying costs a life as usual and restarts the round you were on; out of lives is EXPELLED.
//   won      the courtyard doors open. Go back to room 15, to your bed, and press E to sleep.
//   sleep    the ending.
//
// Bosses are data (BOSSES below): an id from the cast main.js passes in, a name, HP, and which AI drives it. New
// characters slot in by adding an entry (and an ai* method if they fight differently).
import * as THREE from 'three';

// the courtyard: walls at x -26.14 / 20.57 and z -3.74 / 19.49; the common room's platform and the study block bite
// into it, so the fight keeps to the open middle
const ARENA = { x0: -24.4, x1: 19.0, z0: 3.6, z1: 15.6 };
const SPAWN = { x: -3.5, z: 9.6, lx: 12, lz: 9.6 };
const FLOOD = [[-18, 9.6], [-7, 6], [4, 13], [14, 9.6]];
const ENTRIES = [[-22.5, 9.6], [17.5, 9.6], [-12, 14.8], [8, 4.4]];
const MAG = 12, FIRE_GAP = 0.16, RELOAD = 1.25;
const N = (x) => Math.max(0, x);
const rnd = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export const BOSSES = [
  { id: 'mutty', name: 'MUTTY', tag: 'he crawls fast and he lunges.  shoot him when he misses.', hp: 16, ai: 'mutty',
    tips: ['He coils up before he lunges: strafe sideways, don\'t back away in a line.', 'After a lunge he sits still for a second. That\'s your window.', 'Every few hits he scurries off. Reload then (R).'],
    hit: [[0, 0.38, 0.3, 0.42], [0, 0.38, -0.3, 0.42], [0, 0.55, 0.75, 0.26]] },
  { id: 'zoya', name: 'DR ZOYA', tag: 'she keeps her distance and shouts.  dodge sideways.', hp: 20, ai: 'zoya',
    tips: ['Her shouts are slow purple orbs: keep moving sideways and they miss.', 'Below half health she shouts three at once. Dodge wide.', 'If you masked her earlier, she can only manage one slow shout at a time.'],
    hit: [[0, 0.55, 0, 0.32], [0, 1.05, 0, 0.32], [0, 1.5, 0, 0.24]] },
  { id: 'manju', name: 'MANJU', tag: 'when his eyes flare, he charges.  get out of the way.', hp: 34, ai: 'manju',
    tips: ['When his eyes flare he charges in a straight line: sidestep at the last moment.', 'If he slams into the edge of the courtyard he\'s stunned. Shots do double damage.', 'Below half health he flicks three embers at once and charges twice in a row.'],
    hit: [[0, 0.55, 0, 0.34], [0, 1.05, 0, 0.34], [0, 1.5, 0, 0.25]] },
];

function glowTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, inner); gr.addColorStop(0.6, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Finale {
  // o: { scene, camera, audio, voices, story, health, roomDoors, chars() -> { manju, mutty, zoya, komynini },
  //      feet(), teleport(x, feetY, z, lx, lz), placeManjuBehind(feet), push(dx, dz), burst(ms), getCollider(),
  //      listener(), unlock(), onEnd() }
  constructor(o) {
    this.o = o; Object.assign(this, { scene: o.scene, camera: o.camera, audio: o.audio, story: o.story });
    this.phase = null;
    // floodlights over the courtyard, dark until the fight (made now so adding them later doesn't recompile shaders)
    this.flood = FLOOD.map(([x, z]) => { const l = new THREE.PointLight(0xfff0d8, 0, 34, 1.0); l.position.set(x, 7.5, z); this.scene.add(l); return l; });
    // the gun, held bottom right of the view
    const gun = this.gun = new THREE.Group();
    const B = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c, fog: false })); m.position.set(x, y, z); gun.add(m); return m; };
    B(0.045, 0.05, 0.24, 0x30343a, 0, 0.02, -0.02);           // slide
    B(0.047, 0.012, 0.22, 0x4a5058, 0, 0.051, -0.02);         // top edge, catches the light
    B(0.04, 0.03, 0.2, 0x1c1e22, 0, -0.018, -0.01);           // frame
    B(0.038, 0.12, 0.055, 0x1a1b1e, 0, -0.08, 0.075).rotation.x = -0.25;   // grip
    B(0.012, 0.012, 0.012, 0xff8a2a, 0, 0.062, -0.12);        // front sight
    B(0.02, 0.02, 0.03, 0x0d0e10, 0, 0.022, -0.15);           // muzzle
    gun.position.set(0.2, -0.19, -0.42); gun.rotation.y = 0.04; gun.visible = false;
    gun.traverse((m) => { m.userData.noRetro = true; m.renderOrder = 10; if (m.material) { m.material.depthTest = false; m.material.transparent = true; } });
    this.camera.add(gun);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,220,140,.95)', 'rgba(255,120,30,.35)'), blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, fog: false }));
    this.flash.scale.setScalar(0.22); this.flash.position.set(0, 0.022, -0.2); this.flash.visible = false; this.flash.renderOrder = 11; gun.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffc070, 0, 9, 1.6); this.flashLight.position.set(0.2, -0.1, -0.7); this.camera.add(this.flashLight);
    // shot tracer
    this.tracer = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.tracer.frustumCulled = false; this.tracer.userData.noRetro = true; this.scene.add(this.tracer);
    this.tex = { zoya: glowTex('rgba(200,120,255,.95)', 'rgba(120,40,220,.4)'), manju: glowTex('rgba(255,170,60,.95)', 'rgba(255,60,10,.45)') };
    this.shots = [];
    this.ui();
    this.reset();
  }

  get active() { return !!this.phase; }
  get busy() { return this.phase === 'capture' || this.phase === 'sleep'; }
  get inArena() { return this.phase === 'arena'; }
  get boss() { return this.round >= 0 ? this.bosses?.[this.round] : null; }
  // the death screen's card in the courtyard: how to beat whoever got you, not how to sneak past them
  tips(id) { const b = this.phase === 'arena' && BOSSES.find((d) => d.id === id); return b ? { chk: `Courtyard, round ${BOSSES.indexOf(b) + 1}.`, avoid: b.tips } : null; }

  reset() {
    const C = this.o.chars?.() || {};
    for (const b of this.bosses || []) {
      const n = C[b.def.id]; if (!n?.root) continue;
      n.root.rotation.set(0, n.root.rotation.y, 0); n.root.rotation.order = 'XYZ'; n.root.position.y = n.pos?.y ?? n.root.position.y;
      if (n.state === 'boss' || n.state === 'down') { n.state = 'off'; n.root.visible = false; }
    }
    this.phase = null; this.t = 0; this.round = -1; this.bosses = null; this.said = new Set();
    this.trigger = false; this.ammo = MAG; this.reloadT = 0; this.fireT = 0;
    for (const s of this.shots) this.scene.remove(s.sp); this.shots = [];
    for (const l of this.flood) l.intensity = 0;
    this.gun.visible = false; this.flash.visible = false; this.flashLight.intensity = 0; this.tracer.material.opacity = 0;
    this.bossEl.hidden = true; this.ammoEl.hidden = true; this.guideEl.hidden = true; this.endEl.hidden = true;
    this.chaseT = 0; this.safeT = 0; this.restartT = 0; this.route = 0;
  }

  // ------------------------------------------------------------------------------------------------ chase
  startChase() {
    const { manju, mutty, zoya } = this.o.chars();
    this.phase = 'chase'; this.t = 0; this.chaseT = 0; this.safeT = 0; this.restartT = 0;
    mutty?.reset?.(); zoya?.reset?.();                  // just him now
    this.story.banner('ALL THE LIGHTS ARE ON', 'RUN.', 'manju knows exactly where you are.');
    this.audio.stareSting?.(); this.o.burst?.(350);
    this.spawnChaser();
    if (!manju.ready) this.restartT = 1;
  }
  spawnChaser() {
    const { manju } = this.o.chars(), feet = this.o.feet();
    if (!manju.ready) return false;
    manju.enabled = true;
    if (!this.o.placeManjuBehind(feet)) { if (manju.state === 'off' || manju.state === 'cutscene') manju.spawnFar(feet); }
    manju.lastKnown.copy(feet); manju.awareness = 1; manju.avoid = null;
    manju.setState('chase'); manju.speedBoost = 1.5;
    return true;
  }
  updateChase(dt, ctx) {
    const { manju } = this.o.chars();
    if (this.restartT > 0) { this.restartT -= dt; if (this.restartT <= 0 && !this.spawnChaser()) this.restartT = 0.5; return; }
    this.chaseT += dt;
    // he knows where you are, never loses you, and keeps getting faster: 6.9 m/s at once (you run 6.5 for 6 s),
    // 10 m/s after ~15 s
    manju.lastKnown.copy(ctx.feet); manju.lostT = 0; manju.avoid = null;
    manju.speedBoost = Math.min(2.3, 1.5 + this.chaseT * 0.055);
    if (!['chase', 'catch', 'cutscene', 'stare'].includes(manju.state)) manju.setState('chase');
    const d = Math.hypot(manju.pos.x - ctx.feet.x, manju.pos.z - ctx.feet.z), dy = Math.abs(manju.pos.y - ctx.feet.y);
    if (d < 1.25 && dy < 1.3) return this.capture();
    // hiding doesn't work tonight
    this.safeT = ctx.safe || this.story.hidden ? this.safeT + dt : 0;
    if (this.safeT > 2.2) return this.capture(ctx.safe ? 'He doesn\'t stop at the door this time.' : 'The cubicle door flies open.');
    if (this.chaseT > 26) return this.capture('He was right behind you the whole time.');
  }
  onCaught(by) {
    if (this.phase === 'chase' && by === 'manju') { this.capture(); return true; }
    return this.busy;          // nothing else gets you mid-cutscene
  }

  // ------------------------------------------------------------------------------------------------ capture
  capture(line = null) {
    const { manju } = this.o.chars(), cam = this.camera;
    this.phase = 'capture'; this.t = 0; this.said = new Set(); this.capLine = line;
    manju.state = 'cutscene'; manju.speedBoost = 1;
    // he's right in front of you, whatever happened
    const f = new THREE.Vector3(); cam.getWorldDirection(f); f.y = 0; f.normalize();
    const feet = this.o.feet();
    if (Math.hypot(manju.pos.x - feet.x, manju.pos.z - feet.z) > 1.6 || Math.abs(manju.pos.y - feet.y) > 1.2) manju.pos.copy(feet).addScaledVector(f, 0.95);
    manju.yaw = Math.atan2(feet.x - manju.pos.x, feet.z - manju.pos.z);
    if (manju.root) {
      manju.root.visible = true; manju.root.traverse((m) => { if (m.isMesh || m.isSkinnedMesh) m.visible = true; });
      for (const sm of manju.smokes || []) sm.traverse((m) => { if (m.isMesh) m.visible = false; });
      manju.root.position.copy(manju.pos); manju.root.rotation.y = manju.yaw;
      manju.play('Stare', 0.08);
      for (const e of manju.eyes || []) { e.visible = true; e.material.opacity = 1; e.scale.setScalar(0.15 / 1.23); }
    }
    this.audio.scream?.(); this.o.burst?.(800);
    this.story.dialog('*GOT YOU.*', 'MANJU', { face: 'manju', blip: 80, speed: 18, hold: 1300 });
  }
  updateCapture(dt) {
    const { manju } = this.o.chars(), S = this.story, t0 = this.t; this.t += dt;
    const at = (s) => t0 < s && this.t >= s;
    if (this.t < 1.7 && manju.head) {
      const hw = new THREE.Vector3(); manju.head.getWorldPosition(hw);
      const m = new THREE.Matrix4().lookAt(this.camera.position, hw, this.camera.up);
      this.camera.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(m), Math.min(1, dt * 12));
      manju.mixer?.update(dt);
    }
    if (at(1.7)) S.fadeTo(true);
    if (at(2.4)) { if (manju.root) manju.root.visible = false; for (const e of manju.eyes || []) e.visible = false; }
    const narr = { blip: 330, speed: 30, hold: 0 };
    if (at(2.5)) S.dialog(this.capLine ? `${this.capLine}  He drags you out by your collar.` : 'He drags you down the corridor by your collar.', '', narr);
    if (at(5.4)) S.dialog('Through the common room.  Out the library doors.  Into the courtyard.', '', narr);
    if (at(8.6)) S.dialog('You wanted the lights on?  *FINE.*', 'MANJU', { face: 'manju', blip: 92, speed: 24 });
    if (at(11.2)) S.dialog('Now you deal with _all of us._', 'MANJU', { face: 'manju', blip: 80, speed: 22, hold: 1600 });
    if (at(13.6)) this.startArena();
  }
  skip() {          // space during the black: straight to the courtyard
    if (this.phase === 'capture' && this.t > 2) { this.startArena(); return true; }
    return false;
  }

  // ------------------------------------------------------------------------------------------------ arena
  startArena() {
    const S = this.story, C = this.o.chars();
    this.phase = 'arena'; this.t = 0; this.said = new Set(); this.round = -1;
    S.dlgHide();
    this.ground = this.groundAt(SPAWN.x, SPAWN.z);
    this.o.teleport(SPAWN.x, this.ground, SPAWN.z, SPAWN.lx, SPAWN.lz);
    this.o.health?.reset?.();
    this.bosses = BOSSES.filter((d) => C[d.id]?.ready).map((def) => ({ def, hp: def.hp, down: false }));
    for (const b of this.bosses) { const n = C[b.def.id]; n.state = 'boss'; if (n.root) n.root.visible = false; }
    this.o.chars().manju.state = 'boss';
    this.ammo = MAG; this.reloadT = 0;
    S.fadeTo(false);
    this.audio.thump?.(); this.o.burst?.(300);
  }
  groundAt(x, z) {
    const col = this.o.getCollider?.(); if (!col) return 0;
    const rc = this._grc ||= new THREE.Raycaster(); rc.firstHitOnly = true;
    rc.set(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0)); rc.far = 6;
    const h = rc.intersectObject(col, false)[0]; return h ? h.point.y : 0;
  }
  // round i (or retry it): the boss walks in from the side of the courtyard furthest from you
  startRound(i) {
    const C = this.o.chars(), S = this.story;
    this.round = i; const b = this.bosses[i]; if (!b) return this.win();
    const n = C[b.def.id], feet = this.o.feet();
    const [ex, ez] = ENTRIES.reduce((best, e) => (Math.hypot(e[0] - feet.x, e[1] - feet.z) > Math.hypot(best[0] - feet.x, best[1] - feet.z) ? e : best));
    Object.assign(b, { hp: b.def.hp, st: 'enter', t: 0, cd: 2.5, flashT: 0, n, pos: new THREE.Vector3(ex, this.groundAt(ex, ez), ez), yaw: Math.atan2(feet.x - ex, feet.z - ez), hits: 0 });
    n.state = 'boss';
    if (n.root) {
      n.root.rotation.order = 'YXZ'; n.root.rotation.set(0, b.yaw, 0);
      n.root.visible = true; n.root.traverse((m) => { if (m.isMesh || m.isSkinnedMesh) m.visible = true; });
      if (n === C.manju) { for (const sm of n.smokes || []) sm.traverse((m) => { if (m.isMesh) m.visible = false; }); }
    }
    this.mats(b);
    this.anim(b, b.def.id === 'mutty' ? 'Crawl' : 'Walk');
    for (const s of this.shots) this.scene.remove(s.sp); this.shots = [];
    S.banner(`ROUND ${i + 1} OF ${this.bosses.length}`, b.def.name, b.def.tag);
    this.bossEl.hidden = false; this.renderBoss(true);
    if (b.def.id === 'zoya' && S.zoyaMasked) setTimeout(() => S.toast('she\'s still masked', 'her shouts come out muffled: slower, one at a time'), 4500);
  }
  mats(b) {          // the boss's materials, for the hit flash (their own colours remembered once)
    if (b.base) { b.mats.forEach((m, i) => { m.emissive.copy(b.base[i][0]); m.emissiveIntensity = b.base[i][1]; }); return; }
    b.mats = []; b.n.root?.traverse((m) => { if ((m.isMesh || m.isSkinnedMesh) && m.material?.emissive) { const arr = Array.isArray(m.material) ? m.material : [m.material]; for (const mm of arr) if (!b.mats.includes(mm)) b.mats.push(mm); } });
    b.base = b.mats.map((m) => [m.emissive.clone(), m.emissiveIntensity]);
  }
  anim(b, name, fade = 0.15, scale = 1) {
    const n = b.n; if (!n.actions?.[name]) return;
    n.play(name, fade);
    n.actions[name].timeScale = scale; b.clip = name;
  }

  win() {
    const S = this.story;
    this.phase = 'won'; this.round = -1; this.t = 0;
    this.bossEl.hidden = true;
    for (const s of this.shots) this.scene.remove(s.sp); this.shots = [];
    S.banner('THEY\'RE ALL DOWN', 'go back to bed', 'room 15.  you\'ve earned it.');
    // the courtyard doors swing open
    for (const d of this.o.roomDoors.list) if (d.r.kind === 'french' && d.target === 0) this.o.roomDoors.toggle(d, new THREE.Vector3(-3.85, 1, 2));
    this.route = 0; S.render();
  }

  // the bed: E in room 15, next to bed 1
  atBed(feet) { return this.phase === 'won' && feet.y < 2 && Math.hypot(feet.x - 27.3, feet.z - 17.6) < 1.7; }
  hint(feet) { return this.atBed(feet) ? '<span class="key">E</span>sleep' : null; }
  interact(feet) { if (!this.atBed(feet)) return false; this.sleep(); return true; }
  sleep() {
    this.phase = 'sleep'; this.t = 0; this.said = new Set();
    this.gun.visible = false; this.guideEl.hidden = true; this.ammoEl.hidden = true;
  }
  updateSleep(dt) {
    const t0 = this.t; this.t += dt; const at = (s) => t0 < s && this.t >= s, E = this.endEl;
    // lie down: the view sinks onto the pillow and turns up to the ceiling
    const k = Math.min(1, this.t / 1.6);
    this.camera.position.set(27.9 + (1 - k) * -0.4, 0.766 + 0.75 + (1 - k) * 0.6, 17.55);
    this.camera.lookAt(27.9 - 0.3 * (1 - k), 3.5, 17.5 - 0.5 * (1 - k));
    if (at(1.0)) this.story.fadeTo(true);
    if (at(1.8)) {
      E.innerHTML = '<div class="clock"><div class="digits">6<span class="c">:</span>30</div><div class="ampm">AM</div></div><div class="lines"></div><div class="fin" hidden><h1>THE END</h1><p>Manju Mania</p><button>back to menu</button></div>';
      E.hidden = false; E.querySelector('button').addEventListener('click', () => this.o.onEnd?.());
      this.o.unlock?.();
    }
    const L = E.querySelector('.lines');
    const line = (s, text) => { if (at(s) && L) { const p = document.createElement('p'); L.appendChild(p); this.story.typeInto(p, text, 30, 330); } };
    line(2.6, 'You slept.');
    line(4.4, 'Nobody said anything about the lights.');
    line(6.6, 'Your laptop was back on your desk in the morning.');
    line(9.0, 'Komynini was still on his reels.');
    if (at(11.4)) { const f = E.querySelector('.fin'); if (f) f.hidden = false; }
  }

  // ------------------------------------------------------------------------------------------------ gun
  get armed() { return this.phase === 'arena' && this.story.have?.gun && this.story.sel === 5; }
  fire() {
    if (!this.armed || this.reloadT > 0 || this.fireT > 0) return;
    if (this.ammo <= 0) { this.audio.tick?.(); this.reload(); return; }
    this.ammo--; this.fireT = FIRE_GAP; this.kick = 1;
    const a = this.audio; if (a.ctx) { const o = a.out(0, 0); a.noiseHit(o, 700, 0.6, 0.22, 1.0, 'lowpass'); a.noiseHit(o, 3200, 0.7, 0.05, 0.55, 'highpass'); }
    this.flash.visible = true; this.flash.material.rotation = Math.random() * 6; this.flashT = 0.05; this.flashLight.intensity = 5;
    // hitscan from the crosshair, against the boss's body spheres
    const ro = this.camera.position.clone(), rd = new THREE.Vector3(); this.camera.getWorldDirection(rd);
    let end = ro.clone().addScaledVector(rd, 40), hitB = null, best = 40;
    const b = this.boss;
    if (b && !b.down && b.st !== 'dead') {
      const fw = new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw));
      for (const [, y, f, r] of b.def.hit) {
        const c = b.pos.clone().addScaledVector(fw, f); c.y += y;
        const oc = c.clone().sub(ro), tt = oc.dot(rd); if (tt < 0) continue;
        const d2 = oc.lengthSq() - tt * tt; if (d2 > r * r) continue;
        const th = tt - Math.sqrt(r * r - d2); if (th < best) { best = th; hitB = b; }
      }
    }
    const col = this.o.getCollider?.();
    if (col) { const rc = this._frc ||= new THREE.Raycaster(); rc.firstHitOnly = true; rc.set(ro, rd); rc.far = best; const h = rc.intersectObject(col, false)[0]; if (h) { best = h.distance; hitB = null; } }
    end = ro.clone().addScaledVector(rd, best);
    const muzzle = new THREE.Vector3(); this.flash.getWorldPosition(muzzle);
    const pa = this.tracer.geometry.attributes.position; pa.setXYZ(0, muzzle.x, muzzle.y, muzzle.z); pa.setXYZ(1, end.x, end.y, end.z); pa.needsUpdate = true;
    this.tracer.material.opacity = 0.85;
    if (hitB) this.hurtBoss(hitB, hitB.st === 'stagger' ? 2 : 1);
    if (this.ammo === 0) setTimeout(() => this.reload(), 200);
  }
  reload() {
    if (!this.armed && this.phase !== 'arena') return;
    if (this.reloadT > 0 || this.ammo === MAG) return;
    this.reloadT = RELOAD; this.audio.rattle?.(); this.renderAmmo();
  }
  hurtBoss(b, dmg) {
    if (b.st === 'enter' && b.t < 0.6) return;
    b.hp = Math.max(0, b.hp - dmg); b.flashT = 0.09; b.hits++;
    const a = this.audio; if (a.ctx) a.noiseHit(a.out(this.pan(b.pos), 0.2), 1400, 2, 0.06, 0.45);
    this.renderBoss();
    if (b.hp <= 0) this.defeat(b);
    else if (b.def.id === 'mutty' && b.hits % 5 === 0 && b.st !== 'lunge') { b.st = 'flee'; b.t = 0; b.fleeTo = new THREE.Vector3(rnd(ARENA.x0 + 2, ARENA.x1 - 2), 0, rnd(ARENA.z0 + 1, ARENA.z1 - 1)); this.anim(b, 'Crawl', 0.1, 1.8); }
  }
  defeat(b) {
    b.st = 'dead'; b.t = 0; b.down = true; this.audio.thump?.(); this.o.burst?.(250);
    for (const s of this.shots) this.scene.remove(s.sp); this.shots = [];
    const lines = { mutty: ['MUTTY IS DOWN', 'two to go'], zoya: ['DR ZOYA IS DOWN', 'one left. him.'], manju: ['MANJU IS DOWN', 'it\'s over'] }[b.def.id] || [`${b.def.name} IS DOWN`, ''];
    this.story.toast(lines[0], lines[1]);
    if (this.round < this.bosses.length - 1) { this.o.heal?.(2); setTimeout(() => this.story.toast('+2 hearts', 'catch your breath'), 1400); }
  }

  // ------------------------------------------------------------------------------------------------ projectiles
  shoot(from, to, speed, kind, spread = 0) {
    const dir = to.clone().sub(from).normalize();
    if (spread) dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex[kind], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    sp.userData.noRetro = true; sp.scale.setScalar(kind === 'zoya' ? 0.55 : 0.4); sp.position.copy(from); this.scene.add(sp);
    this.shots.push({ sp, v: dir.multiplyScalar(speed), life: 4, kind, dmg: 1 });
  }
  updateShots(dt, feet) {
    for (const s of [...this.shots]) {
      s.sp.position.addScaledVector(s.v, dt); s.life -= dt;
      s.sp.material.rotation += dt * 6;
      const p = s.sp.position, cy = Math.min(feet.y + 1.55, Math.max(feet.y + 0.2, p.y));
      const hit = Math.hypot(p.x - feet.x, p.z - feet.z) < 0.42 && Math.abs(p.y - cy) < 0.4;
      const out = p.x < ARENA.x0 - 3 || p.x > ARENA.x1 + 3 || p.z < ARENA.z0 - 4 || p.z > ARENA.z1 + 4 || p.y < feet.y - 0.3;
      if (hit) this.o.health?.damage(s.dmg, s.kind);
      if (hit || out || s.life <= 0) { this.scene.remove(s.sp); this.shots = this.shots.filter((x) => x !== s); }
    }
  }

  // ------------------------------------------------------------------------------------------------ boss AI
  // shared: walk/turn, stay in the courtyard
  stepBoss(b, dir, speed, dt) {
    b.pos.x += dir.x * speed * dt; b.pos.z += dir.z * speed * dt;
    const hitEdge = b.pos.x < ARENA.x0 || b.pos.x > ARENA.x1 || b.pos.z < ARENA.z0 || b.pos.z > ARENA.z1;
    b.pos.x = THREE.MathUtils.clamp(b.pos.x, ARENA.x0, ARENA.x1); b.pos.z = THREE.MathUtils.clamp(b.pos.z, ARENA.z0, ARENA.z1);
    return hitEdge;
  }
  turn(b, yaw, dt, rate = 8) { b.yaw += angDiff(yaw, b.yaw) * Math.min(1, dt * rate); }
  updateBoss(dt, feet) {
    const b = this.boss; if (!b) return;
    const n = b.n; b.t += dt; b.cd -= dt;
    const to = new THREE.Vector3(feet.x - b.pos.x, 0, feet.z - b.pos.z), dist = to.length(); to.normalize();
    const faceYaw = Math.atan2(to.x, to.z), rage = b.hp / b.def.hp < 0.5;
    if (b.st === 'dead') {
      const k = Math.min(1, b.t / 0.7);
      if (n.root) { if (b.def.id === 'mutty') { n.root.rotation.z = k * 1.5; n.root.position.y = b.pos.y + k * 0.15; } else n.root.rotation.x = -k * Math.PI / 2; }
      if (k < 1) n.mixer?.update(dt * (1 - k));
      if (b.t > 3.2 && !b.next) { b.next = true; this.startRound(this.round + 1); }
      return;
    }
    if (b.st === 'enter') {               // walks in a few metres, facing you; fights after ~2 s
      this.turn(b, faceYaw, dt, 6); this.stepBoss(b, to, b.def.id === 'mutty' ? 2.6 : 1.6, dt);
      if (b.t > 2.2) { b.st = 'fight'; b.t = 0; b.cd = 0.6; }
    } else this[`ai_${b.def.ai}`](b, dt, feet, to, dist, faceYaw, rage);
    // nobody stands inside you: they stop at arm's length (the hit still lands)
    const sx = b.pos.x - feet.x, sz = b.pos.z - feet.z, sd = Math.hypot(sx, sz), keep = b.def.id === 'mutty' ? 0.85 : 0.75;
    if (sd < keep) { const k = sd > 1e-3 ? keep / sd : 0; b.pos.x = feet.x + (k ? sx * k : -to.x * keep); b.pos.z = feet.z + (k ? sz * k : -to.z * keep); }
    // hit flash
    if (b.flashT > 0) { b.flashT -= dt; b.mats.forEach((m, i) => { m.emissive.setRGB(1, 0.15, 0.1); m.emissiveIntensity = 1.6; }); }
    else if (b.flashed !== false) { b.mats.forEach((m, i) => { m.emissive.copy(b.base[i][0]); m.emissiveIntensity = b.base[i][1]; }); }
    b.flashed = b.flashT > 0;
    // drive the model
    if (n.root) { n.root.position.copy(b.pos); n.root.rotation.y = b.yaw; }
    n.pos.copy(b.pos); n.yaw = b.yaw;
    n.mixer?.update(dt);
    if (b.def.id === 'manju' && n.eyes) for (const e of n.eyes) { e.visible = true; const hot = b.st === 'stare' || b.st === 'charge'; e.material.opacity = hot ? 1 : 0.7; e.scale.setScalar((hot ? 0.2 : 0.09) / 1.23); }
  }
  contact(b, dist, dmg, src) { if (dist < 0.95) return this.o.health?.damage(dmg, src); return false; }

  // Mutty: crawls at you, stops, coils (the tell), lunges straight; misses leave him open for a moment
  ai_mutty(b, dt, feet, to, dist, faceYaw, rage) {
    const sp = rage ? 1.25 : 1;
    switch (b.st) {
      case 'fight':
        this.turn(b, faceYaw + Math.sin(b.t * 2.3) * 0.5, dt, 7);
        this.stepBoss(b, new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw)), 3.6 * sp, dt);
        if (b.clip !== 'Crawl') this.anim(b, 'Crawl', 0.12, 1.5 * sp);
        if ((b.stepT = (b.stepT || 0) - dt) <= 0) { b.stepT = 0.28; this.audio.muttyScuttle?.(this.pan(b.pos), Math.min(1, dist / 16), 0.35); }
        if (this.contact(b, dist, 1, 'mutty')) this.audio.muttyBite?.(this.pan(b.pos));
        if (dist < 6.5 && b.cd <= 0) { b.st = 'coil'; b.t = 0; this.anim(b, 'Attack', 0.08, 0.6); this.audio.muttyScuttle?.(this.pan(b.pos), 0.1, 0.6); }
        break;
      case 'coil':
        this.turn(b, faceYaw, dt, 14);
        if (b.t > (rage ? 0.42 : 0.6)) { b.st = 'lunge'; b.t = 0; b.dir = to.clone(); b.bit = false; this.anim(b, 'Crawl', 0.05, 3); }
        break;
      case 'lunge':
        this.stepBoss(b, b.dir, 13, dt);
        if (!b.bit && dist < 1.1) { b.bit = this.o.health?.damage(1, 'mutty'); if (b.bit) this.audio.muttyBite?.(this.pan(b.pos)); }
        if (b.t > 0.5) { b.st = 'recover'; b.t = 0; this.anim(b, 'Idle', 0.15); }
        break;
      case 'recover':
        if (b.t > (rage ? 0.7 : 1.1)) { b.st = 'fight'; b.t = 0; b.cd = rage ? 1.4 : 2.2; }
        break;
      case 'flee': {
        const d = new THREE.Vector3(b.fleeTo.x - b.pos.x, 0, b.fleeTo.z - b.pos.z), L = d.length();
        if (L > 0.3) { d.normalize(); this.turn(b, Math.atan2(d.x, d.z), dt, 10); this.stepBoss(b, d, 6, dt); }
        if (L < 0.5 || b.t > 1.8) { b.st = 'fight'; b.t = 0; b.cd = 0.8; }
        break;
      }
    }
  }

  // Dr Zoya: keeps 8-13 m off, sidesteps, points and shouts; each shout is a slow purple orb (three at once when
  // she's hurt; slower and one at a time if she's wearing your mask)
  ai_zoya(b, dt, feet, to, dist, faceYaw, rage) {
    const masked = !!this.story.zoyaMasked;
    this.turn(b, faceYaw, dt, 8);
    if (b.st === 'fight') {
      b.side = b.side || 1; if ((b.sideT = (b.sideT || 0) - dt) <= 0) { b.sideT = rnd(1.2, 2.6); b.side *= -1; }
      const mv = new THREE.Vector3(to.z * b.side, 0, -to.x * b.side).multiplyScalar(0.8);
      if (dist < 8) mv.addScaledVector(to, -1.2); else if (dist > 13) mv.addScaledVector(to, 1);
      const L = mv.length(); if (L > 0.01) { mv.divideScalar(L); if (this.stepBoss(b, mv, 2.4, dt)) b.side *= -1; }
      if (b.clip !== 'Walk') this.anim(b, 'Walk', 0.15, 2.4);
      if (this.contact(b, dist, 1, 'zoya')) { /* shoved */ }
      if (b.cd <= 0) { b.st = 'point'; b.t = 0; this.anim(b, 'Point', 0.1, 1.6); }
    } else if (b.st === 'point') {
      if (b.t > 0.45) {
        const from = b.pos.clone(); from.y += 1.45; from.addScaledVector(new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw)), 0.4);
        const aim = feet.clone(); aim.y += 1.0;
        const speed = masked ? 6.5 : 9.5;
        if (rage && !masked) for (const a of [-0.22, 0, 0.22]) this.shoot(from, aim, speed, 'zoya', a);
        else this.shoot(from, aim, speed, 'zoya');
        this.audio.zoyaShout?.(this.pan(b.pos));
        if (!masked && Math.random() < 0.35) { const v = this.o.voices; v?.play?.(v.pick?.('zoya', ['zoya_1', 'zoya_2', 'zoya_3']), b.pos.clone(), { listener: this.o.listener(), gain: 1.4, ref: 6 }); }
        b.st = 'fight'; b.t = 0; b.cd = (rage ? 1.05 : 1.55) * (masked ? 1.4 : 1);
      }
    }
  }

  // Manju: walks you down and flicks embers; every few seconds his eyes flare (the tell) and he charges in a straight
  // line. Run into him and it's two hearts. If he slams into the edge of the courtyard he's stunned: shots do double.
  ai_manju(b, dt, feet, to, dist, faceYaw, rage) {
    switch (b.st) {
      case 'fight': {
        this.turn(b, faceYaw, dt, 6);
        this.stepBoss(b, to, rage ? 2.9 : 2.1, dt);
        if (b.clip !== 'Walk') this.anim(b, 'Walk', 0.15, (rage ? 2.9 : 2.1) / 1.25);
        if ((b.stepT = (b.stepT || 0) - dt) <= 0) { b.stepT = 0.5; this.audio.slapAt?.(this.pan(b.pos), Math.min(1, dist / 20), 0.45); }
        if (this.contact(b, dist, 1, 'manju')) this.knock(to, 1.6);
        b.ember = (b.ember ?? 1.5) - dt;
        if (b.ember <= 0 && dist > 3) {
          b.ember = rage ? 1.5 : 2.3;
          const from = b.pos.clone(); from.y += 1.35; const aim = feet.clone(); aim.y += 1.0;
          if (rage) for (const a of [-0.18, 0, 0.18]) this.shoot(from, aim, 12, 'manju', a); else this.shoot(from, aim, 12, 'manju');
          this.audio.crackle?.(this.pan(b.pos), 0.2);
        }
        if (b.cd <= 0 && dist > 2.5) { b.st = 'stare'; b.t = 0; this.anim(b, 'Stare', 0.1); this.audio.stareSting?.(); }
        break;
      }
      case 'stare':
        this.turn(b, faceYaw, dt, 12);
        if (b.t > (rage ? 0.65 : 0.9)) { b.st = 'charge'; b.t = 0; b.dir = to.clone(); b.hitP = false; this.anim(b, 'Chase', 0.06, 1.4); }
        break;
      case 'charge': {
        const edge = this.stepBoss(b, b.dir, rage ? 15 : 13, dt);
        if ((b.stepT = (b.stepT || 0) - dt) <= 0) { b.stepT = 0.18; this.audio.slapAt?.(this.pan(b.pos), Math.min(1, dist / 20), 0.7); }
        if (!b.hitP && dist < 1.2 && this.o.health?.damage(2, 'manju')) { b.hitP = true; this.knock(b.dir, 3.2); this.o.burst?.(200); }
        if (edge) { b.st = 'stagger'; b.t = 0; this.anim(b, 'Idle', 0.1); this.audio.thump?.(); this.story.toast('he hit the wall', 'shoot him: double damage'); }
        else if (b.t > 1.4) { b.st = 'recover'; b.t = 0; this.anim(b, 'Idle', 0.15); }
        break;
      }
      case 'stagger':
        if (b.t > 1.6) { b.st = 'fight'; b.t = 0; b.cd = rage ? rnd(1.6, 2.6) : rnd(3, 4.5); }
        break;
      case 'recover':
        this.turn(b, faceYaw, dt, 5);
        if (b.t > (rage ? 0.35 : 0.7)) {
          if (rage && b.hp / b.def.hp < 0.25 && !b.double) { b.double = true; b.st = 'stare'; b.t = 0.3; this.anim(b, 'Stare', 0.1); this.audio.stareSting?.(); }
          else { b.double = false; b.st = 'fight'; b.t = 0; b.cd = rage ? rnd(2.2, 3.4) : rnd(3.8, 5.5); }
        }
        break;
    }
  }
  knock(dir, m) { this.o.push?.(dir.x * m, dir.z * m); }
  pan(p) {
    const f = new THREE.Vector3(); this.camera.getWorldDirection(f);
    const r = new THREE.Vector3(-f.z, 0, f.x).normalize(), to = p.clone().sub(this.camera.position).setY(0).normalize();
    return Math.max(-1, Math.min(1, to.dot(r)));
  }
  clampPlayer(pos) {
    if (this.phase !== 'arena') return;
    pos.x = THREE.MathUtils.clamp(pos.x, ARENA.x0 - 0.8, ARENA.x1 + 0.8); pos.z = THREE.MathUtils.clamp(pos.z, ARENA.z0 - 0.8, ARENA.z1 + 0.8);
  }

  // ------------------------------------------------------------------------------------------------ per frame
  // ctx: { feet, safe }; runs while you're playing (not paused, not on the death screen)
  update(dt, ctx) {
    if (this.phase === 'chase') this.updateChase(dt, ctx);
    else if (this.phase === 'capture') this.updateCapture(dt);
    else if (this.phase === 'sleep') this.updateSleep(dt);
    else if (this.phase === 'arena') this.updateArena(dt, ctx);
    // gun, flash, tracer
    this.gun.visible = this.armed || (this.phase === 'won' && this.story.sel === 5);
    this.fireT = N(this.fireT - dt);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.visible = false; this.flashLight.intensity = 0; } }
    this.tracer.material.opacity = N(this.tracer.material.opacity - dt * 14);
    this.kick = N((this.kick || 0) - dt * 9);
    const rl = this.reloadT > 0 ? Math.sin(Math.min(1, 1 - this.reloadT / RELOAD) * Math.PI) : 0;
    this.gun.position.set(0.2, -0.19 - rl * 0.12, -0.42 + this.kick * 0.05); this.gun.rotation.set(this.kick * 0.22 + rl * 0.6, 0.04, rl * 0.3);
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { this.ammo = MAG; this.renderAmmo(); } }
    if (this.trigger && this.armed) this.fire();
    this.updateGuide(ctx);
  }
  updateArena(dt, ctx) {
    const t0 = this.t; this.t += dt; const at = (s) => t0 < s && this.t >= s, S = this.story;
    // floodlights clunk on one at a time
    this.flood.forEach((l, i) => { if (at(0.5 + i * 0.4)) { this.audio.slam?.(this.pan(l.position)); this.o.burst?.(90); } l.intensity = this.t > 0.5 + i * 0.4 ? 18 * (0.94 + Math.random() * 0.06) : 0; });
    if (at(1.0)) S.banner('THE COURTYARD', 'win, or get expelled', 'no way out until they\'re all down.');
    if (at(3.4)) S.dialog('BRO.  *CATCH.*', 'COWSHIT KOMYNINI', { face: 'komynini', blip: 210, speed: 30, hold: 1800 });
    if (at(4.6)) { S.giveGun(); this.audio.pickup?.() ?? this.audio.tick?.(); S.toast('a gun?!', '[click] shoot   [R] reload   your hearts are full'); }
    if (at(6.8) && this.round < 0) this.startRound(0);
    if (this.round >= 0) this.updateBoss(dt, ctx.feet);
    this.updateShots(dt, ctx.feet);
    const { manju } = this.o.chars(); manju.alert = this.round >= 0 ? 0.55 : 0;       // the chase music under the fight
    this.renderAmmo();
  }
  // died in the courtyard (or during the chase): what main's Try again does next
  retry() {
    if (this.phase === 'arena') {
      this.ammo = MAG; this.reloadT = 0; this.trigger = false;
      for (const s of this.shots) this.scene.remove(s.sp); this.shots = [];
      this.o.teleport(SPAWN.x, this.ground ?? 0, SPAWN.z, SPAWN.lx, SPAWN.lz);
      if (this.round >= 0) {
        const r = this.round, b = this.bosses[r];
        if (b.down) { if (!b.next) { b.next = true; this.startRound(r + 1); } }       // you went down just after he did
        else { b.next = false; if (b.n?.root) b.n.root.rotation.set(0, b.yaw, 0); this.startRound(r); }
      }
      return 'arena';
    }
    if (this.phase === 'chase') { this.restartT = 3; this.chaseT = 0; return 'chase'; }
    return null;
  }

  // where to go next, as an arrow at the top of the screen: down to the switches, or back to bed
  updateGuide(ctx) {
    const S = this.story, feet = ctx.feet; let target = null, text = '';
    if (S.phase === 'lights') {
      const fl = feet.y < 2.4 ? 0 : feet.y < 5.6 ? 1 : 2;
      if (fl > 0) {
        const st = [[-27.8, 4.3, 'west'], [22.1, 4.3, 'east']].reduce((a, s) => (Math.hypot(s[0] - feet.x, s[1] - feet.z) < Math.hypot(a[0] - feet.x, a[1] - feet.z) ? s : a));
        target = [st[0], st[1]]; text = `go DOWN to the ground floor · ${st[2]} stairs`;
      } else {
        let best = null, bd = Infinity;
        for (const sw of S.switches) if (!sw.on) { const d = Math.hypot(sw.pos.x - feet.x, sw.pos.z - feet.z); if (d < bd) { bd = d; best = sw; } }
        if (best) { target = [best.pos.x, best.pos.z]; text = `light switch · ${Math.round(bd)} m · ${best.name}`; }
      }
    } else if (this.phase === 'won') {
      const R = [[-3.85, 2.6], [-3.6, -2.4], [-3.5, -7.9], [23.0, -7.9], [24.45, -6], [24.45, 17.77], [26.6, 17.9], [27.3, 17.9]];
      if (this.route < R.length - 1 && Math.hypot(R[this.route][0] - feet.x, R[this.route][1] - feet.z) < 2.2) this.route++;
      target = R[this.route]; text = this.atBed(feet) ? 'press E to sleep' : this.route >= 6 ? 'your bed' : 'back to room 15';
    }
    if (!target || S.busy) { this.guideEl.hidden = true; return; }
    const f = new THREE.Vector3(); this.camera.getWorldDirection(f); f.y = 0; f.normalize();
    const r = new THREE.Vector3(-f.z, 0, f.x), tx = target[0] - feet.x, tz = target[1] - feet.z;
    const ang = Math.atan2(tx * r.x + tz * r.z, tx * f.x + tz * f.z);
    this.guideEl.hidden = false;
    this.guideEl.querySelector('.ar').style.transform = `rotate(${ang.toFixed(3)}rad)`;
    const tEl = this.guideEl.querySelector('.tx'); if (tEl.textContent !== text) tEl.textContent = text;
  }

  // ------------------------------------------------------------------------------------------------ UI
  ui() {
    const el = (id, html) => { const e = document.createElement('div'); e.id = id; e.innerHTML = html; e.hidden = true; document.body.appendChild(e); return e; };
    this.bossEl = el('boss', '<div class="nm"><b></b><span></span></div><div class="bar"><i class="lag"></i><i class="fill"></i></div>');
    this.ammoEl = el('ammo', '<b></b><span></span>');
    this.guideEl = el('guide', '<div class="ar">▲</div><div class="tx"></div>');
    this.endEl = el('ending', '');
  }
  renderBoss(snap = false) {
    const b = this.boss; if (!b) return;
    this.bossEl.querySelector('b').textContent = b.def.name;
    this.bossEl.querySelector('span').textContent = `round ${this.round + 1} of ${this.bosses.length}`;
    const pct = (b.hp / b.def.hp * 100).toFixed(1) + '%';
    this.bossEl.querySelector('.fill').style.width = pct;
    const lag = this.bossEl.querySelector('.lag'); lag.style.transition = snap ? 'none' : ''; lag.style.width = pct;
  }
  renderAmmo() {
    const show = this.phase === 'arena' && this.story.have?.gun;
    this.ammoEl.hidden = !show; if (!show) return;
    const t = this.reloadT > 0 ? 'reloading…' : this.ammo === 0 ? 'R to reload' : '';
    const key = `${this.ammo}|${t}`; if (key === this._ammoKey) return; this._ammoKey = key;
    this.ammoEl.querySelector('b').textContent = `${this.ammo} / ${MAG}`;
    this.ammoEl.querySelector('span').textContent = t;
    this.ammoEl.classList.toggle('low', this.ammo <= 3);
  }
}
