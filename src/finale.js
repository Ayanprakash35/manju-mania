// The finale: what happens when the last corridor light comes on.
//
//   chase    Manju comes for you from somewhere down the corridor and does not stop: he knows where you are and gets
//            faster every second (a little slower than your sprint at first, much faster after ~15 s). Room 15, the
//            cubicles and the dark don't help, and after 38 s he gets you whatever happens.
//   capture  his face, then black: he drags you down and throws you into the main courtyard.
//   arena    floodlights clunk on, Komynini throws you a gun from the window, and you fight them one at a time like
//            bosses: Mutty, then Dr Zoya, then Manju. You can't leave the courtyard until they're all down or you are.
//            Dying costs a life as usual and restarts the round you were on; out of lives is EXPELLED.
//   won      the courtyard doors open. Go back to room 15, to your bed, and press E to sleep.
//   sleep    the ending.
//
// The bosses move the way they move everywhere else (Mutty crawls, Zoya walks, Manju runs), with the animation speed
// matched to how fast they're going so nobody slides, and they attack with things that are theirs:
//   Mutty   crawls round you, rears up, gargles and spits pan masala in an arc (it splats red where it lands); lunges
//           if you get close
//   Zoya    walks to a new spot, faces you, tilts her head back while a whine builds at her mouth, then snaps forward
//           and a sound wave rolls across the courtyard at you
//   Manju   runs at you, stops to wind up and throw a lit cigar; when his eyes flare he charges in a straight line
// On top of the clips, a few bones are posed by hand (head tilt, arm wind-up, a flinch when you hit them).
//
// Bosses are data (BOSSES below). A new character slots in with an entry and an ai_* method.
import * as THREE from 'three';
import { makeViewGun, lightViewGun } from './viewgun.js';

// the courtyard: walls at x -26.14 / 20.57 and z -3.74 / 19.49; the common room's platform and the study block bite
// into it, so the fight keeps to the open middle
const ARENA = { x0: -24.4, x1: 19.0, z0: 3.6, z1: 15.6 };
const SPAWN = { x: -3.5, z: 9.6, lx: 12, lz: 9.6 };
const FLOOD = [[-18, 9.6], [-7, 6], [4, 13], [14, 9.6]];
const ENTRIES = [[-22.5, 9.6], [17.5, 9.6], [-12, 14.8], [8, 4.4]];
const MAG = 12, FIRE_GAP = 0.16, RELOAD = 1.25, GRAV = 12;
// how fast each clip moves its feet at timeScale 1 (m/s), to match the clip speed to the real speed
const NATIVE = { manju: { Walk: 1.25, Chase: 4.6 }, zoya: { Walk: 0.83 }, mutty: { Crawl: 1.2 } };
const N = (x) => Math.max(0, x);
const rnd = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const BOSSES = [
  { id: 'mutty', name: 'MUTTY', tag: 'he rears up before he spits.  move.', hp: 16, ai: 'mutty',
    tips: ['When he rears up and gargles, the spit is coming: keep moving sideways.', 'Don\'t stand in the red splats.', 'Get too close and he lunges. After a lunge he sits still for a second.'],
    hit: [[0, 0.38, 0.3, 0.42], [0, 0.38, -0.3, 0.42], [0, 0.55, 0.75, 0.26]] },
  { id: 'zoya', name: 'DR ZOYA', tag: 'when her head goes back, the shout is coming.', hp: 20, ai: 'zoya',
    tips: ['Her head tilts back and a whine builds before every shout. Move then, not after.', 'The sound wave gets wider as it travels: dodge early, or get close.', 'If you masked her earlier, the wave is smaller and slower.'],
    hit: [[0, 0.55, 0, 0.32], [0, 1.05, 0, 0.32], [0, 1.5, 0, 0.24]] },
  { id: 'manju', name: 'MANJU', tag: 'he throws cigars.  when his eyes flare, he charges.', hp: 34, ai: 'manju',
    tips: ['When he pulls his arm back, a cigar is coming: step aside.', 'When his eyes flare he charges in a straight line. Sidestep at the last moment.', 'If he slams into the edge of the courtyard he\'s stunned. Shots do double damage.'],
    hit: [[0, 0.55, 0, 0.34], [0, 1.05, 0, 0.34], [0, 1.5, 0, 0.25]] },
];

function glowTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, inner); gr.addColorStop(0.6, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function splatTex() {            // a red-orange pan masala splat, pixel-chunky
  const S = 32, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 6.28, r = Math.random() < 0.7 ? Math.random() * 7 : 7 + Math.random() * 8, s = 2 + Math.random() * (r < 7 ? 6 : 2);
    g.fillStyle = Math.random() < 0.6 ? '#8e1d10' : '#b5381a'; g.fillRect((16 + Math.cos(a) * r - s / 2) | 0, (16 + Math.sin(a) * r - s / 2) | 0, s | 0, s | 0);
  }
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Finale {
  // o: { scene, camera, audio, voices, story, health, roomDoors, chars() -> { manju, mutty, zoya, komynini },
  //      feet(), teleport(x, feetY, z, lx, lz), push(dx, dz), heal(n), burst(ms), getCollider(), listener(),
  //      unlock(), onEnd() }
  constructor(o) {
    this.o = o; Object.assign(this, { scene: o.scene, camera: o.camera, audio: o.audio, story: o.story });
    this.phase = null;
    // floodlights over the courtyard, dark until the fight (made now so adding them later doesn't recompile shaders)
    this.flood = FLOOD.map(([x, z]) => { const l = new THREE.PointLight(0xfff0d8, 0, 34, 1.0); l.position.set(x, 7.5, z); this.scene.add(l); return l; });
    // the gun in your hand, bottom right of the view (src/viewgun.js)
    const vg = makeViewGun(); this.gun = vg.group; this.muzzle = vg.muzzle;
    this.gun.scale.setScalar(0.8); this.gun.position.set(0.15, -0.15, -0.32); this.gun.visible = false; this.camera.add(this.gun); lightViewGun(this.gun, 1.1);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,220,140,.95)', 'rgba(255,120,30,.35)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    this.flash.scale.setScalar(0.2); this.flash.visible = false; this.flash.userData.noRetro = true; this.muzzle.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffc070, 0, 9, 1.6); this.flashLight.position.set(0.2, -0.1, -0.7); this.camera.add(this.flashLight);
    this.tracer = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(), V()]), new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.tracer.frustumCulled = false; this.tracer.userData.noRetro = true; this.scene.add(this.tracer);
    this.tex = { charge: glowTex('rgba(220,170,255,.95)', 'rgba(140,60,230,.45)'), ember: glowTex('rgba(255,170,60,.95)', 'rgba(255,60,10,.45)'), smoke: glowTex('rgba(150,150,150,.5)', 'rgba(90,90,90,.2)'), spit: glowTex('rgba(200,60,30,.9)', 'rgba(120,20,10,.4)'), splat: splatTex() };
    this.shots = []; this.waves = []; this.fx = [];
    this.ui();
    this.reset();
  }

  get active() { return !!this.phase; }
  get busy() { return this.phase === 'capture' || this.phase === 'sleep'; }
  get inArena() { return this.phase === 'arena'; }
  get boss() { return this.round >= 0 ? this.bosses?.[this.round] : null; }
  // the death screen's card in the courtyard: how to beat whoever got you, not how to sneak past them
  tips(id) { const b = this.phase === 'arena' && BOSSES.find((d) => d.id === id); return b ? { chk: `Courtyard, round ${BOSSES.indexOf(b) + 1}.`, avoid: b.tips } : null; }

  clearFx() {
    for (const s of this.shots) this.scene.remove(s.obj); for (const w of this.waves) this.scene.remove(w.obj); for (const f of this.fx) this.scene.remove(f.obj);
    this.shots = []; this.waves = []; this.fx = [];
    if (this.chargeGlow) this.chargeGlow.visible = false;
  }
  reset() {
    const C = this.o.chars?.() || {};
    for (const b of this.bosses || []) {
      this.unpose(b);
      const n = C[b.def.id]; if (!n?.root) continue;
      n.root.rotation.set(0, n.root.rotation.y, 0); n.root.rotation.order = 'XYZ'; n.root.position.y = n.pos?.y ?? n.root.position.y;
      if (n.state === 'boss') { n.state = 'off'; n.root.visible = false; }
    }
    this.phase = null; this.t = 0; this.round = -1; this.bosses = null;
    this.trigger = false; this.ammo = MAG; this.reloadT = 0; this.fireT = 0;
    this.clearFx();
    for (const l of this.flood) l.intensity = 0;
    this.gun.visible = false; this.flash.visible = false; this.flashLight.intensity = 0; this.tracer.material.opacity = 0;
    this.bossEl.hidden = true; this.ammoEl.hidden = true; this.guideEl.hidden = true; this.endEl.hidden = true;
    this.chaseT = 0; this.safeT = 0; this.restartT = 0; this.route = 0; this.pvel = V(); this.pprev = null;
  }

  // ------------------------------------------------------------------------------------------------ chase
  startChase() {
    const { manju, mutty, zoya } = this.o.chars();
    this.phase = 'chase'; this.t = 0; this.chaseT = 0; this.safeT = 0; this.restartT = 0;
    mutty?.reset?.(); zoya?.reset?.();                  // just him now
    this.story.banner('ALL THE LIGHTS ARE ON', 'RUN.', 'manju knows exactly where you are.');
    this.audio.stareSting?.(); this.o.burst?.(350);
    if (!this.spawnChaser()) this.restartT = 1;
  }
  // he starts 18-30 m down the corridors on your floor, out of sight if possible, with a real walk to you
  spawnChaser() {
    const { manju } = this.o.chars(), feet = this.o.feet(), nav = manju.nav;
    if (!manju.ready || !nav?.ready) return false;
    manju.enabled = true;
    const goal = nav.nearest(feet); let pick = -1, best = Infinity;
    const f = V(); this.camera.getWorldDirection(f); f.y = 0; f.normalize();
    for (let t = 0; t < 500; t++) {
      const i = Math.floor(Math.random() * nav.x.length);
      if (!nav.reach[i] || Math.abs(nav.y[i] - feet.y) > 1.2) continue;
      const dx = nav.x[i] - feet.x, dz = nav.z[i] - feet.z, d = Math.hypot(dx, dz);
      if (d < 18 || d > 30) continue;
      const score = Math.abs(d - 23) + ((dx * f.x + dz * f.z) / d > 0.3 ? 8 : 0) + Math.random() * 3;   // behind you is better
      if (score < best) { const p = nav.path(i, goal, 6000); if (p && p.length * 0.35 < d * 1.8) { best = score; pick = i; } }
      if (best < 3) break;
    }
    if (pick >= 0) manju.place(nav.pos(pick)); else if (manju.state === 'off' || manju.state === 'cutscene') manju.spawnFar(feet);
    manju.lastKnown.copy(feet); manju.awareness = 1; manju.avoid = null;
    manju.setState('chase'); manju.speedBoost = 1.0;
    return true;
  }
  updateChase(dt, ctx) {
    const { manju } = this.o.chars();
    if (this.restartT > 0) { this.restartT -= dt; if (this.restartT <= 0 && !this.spawnChaser()) this.restartT = 0.5; return; }
    this.chaseT += dt;
    // he knows where you are, never loses you, and keeps getting faster: 5.6 m/s at first with every light on
    // (your sprint is 6.5, for 6 s), 7.6 after 10 s, ~10 after 20 s
    manju.lastKnown.copy(ctx.feet); manju.lostT = 0; manju.avoid = null;
    manju.speedBoost = Math.min(2.0, 1.0 + this.chaseT * 0.042);
    if (!['chase', 'catch', 'cutscene', 'stare'].includes(manju.state)) manju.setState('chase');
    const d = Math.hypot(manju.pos.x - ctx.feet.x, manju.pos.z - ctx.feet.z), dy = Math.abs(manju.pos.y - ctx.feet.y);
    if (d < 1.25 && dy < 1.3) return this.capture();
    // hiding doesn't work tonight
    this.safeT = ctx.safe || this.story.hidden ? this.safeT + dt : 0;
    if (this.safeT > 3) return this.capture(ctx.safe ? 'He doesn\'t stop at the door this time.' : 'The cubicle door flies open.');
    if (this.chaseT > 38) return this.capture('He was right behind you the whole time.');
  }
  onCaught(by) {
    if (this.phase === 'chase' && by === 'manju') { this.capture(); return true; }
    return this.busy;          // nothing else gets you mid-cutscene
  }

  // ------------------------------------------------------------------------------------------------ capture
  capture(line = null) {
    const { manju } = this.o.chars(), cam = this.camera;
    this.phase = 'capture'; this.t = 0; this.capLine = line;
    manju.state = 'cutscene'; manju.speedBoost = 1;
    const f = V(); cam.getWorldDirection(f); f.y = 0; f.normalize();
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
      const hw = V(); manju.head.getWorldPosition(hw);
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
    this.phase = 'arena'; this.t = 0; this.round = -1;
    S.dlgHide();
    this.ground = this.groundAt(SPAWN.x, SPAWN.z);
    this.o.teleport(SPAWN.x, this.ground, SPAWN.z, SPAWN.lx, SPAWN.lz);
    this.o.health?.reset?.();
    this.bosses = BOSSES.filter((d) => C[d.id]?.ready).map((def) => ({ def, hp: def.hp, down: false }));
    for (const b of this.bosses) { const n = C[b.def.id]; n.state = 'boss'; if (n.root) n.root.visible = false; }
    C.manju.state = 'boss';
    this.ammo = MAG; this.reloadT = 0;
    S.fadeTo(false);
    this.audio.thump?.(); this.o.burst?.(300);
  }
  groundAt(x, z) {
    const col = this.o.getCollider?.(); if (!col) return 0;
    const rc = this._grc ||= new THREE.Raycaster(); rc.firstHitOnly = true;
    rc.set(V(x, 3, z), V(0, -1, 0)); rc.far = 6;
    const h = rc.intersectObject(col, false)[0]; return h ? h.point.y : 0;
  }
  // round i (or retry it): the boss comes in from the side of the courtyard furthest from you
  startRound(i) {
    const C = this.o.chars(), S = this.story;
    this.round = i; const b = this.bosses[i]; if (!b) return this.win();
    const n = C[b.def.id], feet = this.o.feet();
    const [ex, ez] = ENTRIES.reduce((best, e) => (Math.hypot(e[0] - feet.x, e[1] - feet.z) > Math.hypot(best[0] - feet.x, best[1] - feet.z) ? e : best));
    this.unpose(b);
    Object.assign(b, { hp: b.def.hp, st: 'enter', t: 0, cd: 1.5, flashT: 0, flinch: 0, n, pos: V(ex, this.groundAt(ex, ez), ez), yaw: Math.atan2(feet.x - ex, feet.z - ez), hits: 0, clip: null, pose: {}, next: false, speed: 0 });
    n.state = 'boss';
    if (n.root) {
      n.root.rotation.order = 'YXZ'; n.root.rotation.set(0, b.yaw, 0); n.root.position.copy(b.pos);
      n.root.visible = true; n.root.traverse((m) => { if (m.isMesh || m.isSkinnedMesh) m.visible = true; });
      if (n === C.manju) { for (const sm of n.smokes || []) sm.traverse((m) => { if (m.isMesh) m.visible = false; }); }
      for (const e of n.eyes || []) e.visible = n === C.manju;
    }
    this.mats(b);
    this.clearFx();
    S.banner(`ROUND ${i + 1} OF ${this.bosses.length}`, b.def.name, b.def.tag);
    this.bossEl.hidden = false; this.renderBoss(true);
    if (b.def.id === 'zoya' && S.zoyaMasked) setTimeout(() => S.toast('she\'s still masked', 'her shout comes out muffled: smaller, slower'), 4500);
  }
  mats(b) {          // the boss's materials, for the hit tint (their own colours remembered once)
    if (b.base) { b.mats.forEach((m, i) => { m.emissive.copy(b.base[i][0]); m.emissiveIntensity = b.base[i][1]; }); return; }
    b.mats = []; b.n.root?.traverse((m) => { if ((m.isMesh || m.isSkinnedMesh) && m.material?.emissive) { const arr = Array.isArray(m.material) ? m.material : [m.material]; for (const mm of arr) if (!b.mats.includes(mm)) b.mats.push(mm); } });
    b.base = b.mats.map((m) => [m.emissive.clone(), m.emissiveIntensity]);
  }
  // play a clip with its speed matched to how fast they're actually moving
  gait(b, clip, speed = 0) {
    const n = b.n; if (!n.actions?.[clip]) return;
    if (b.clip !== clip) { n.play(clip, 0.18); b.clip = clip; }
    const nat = NATIVE[b.def.id]?.[clip];
    n.actions[clip].timeScale = nat && speed > 0 ? THREE.MathUtils.clamp(speed / nat, 0.55, 2.4) : 1;
  }
  // hand-posed bones on top of the clip: b.pose = { boneName: [rx, ry, rz] }; undone before the next mixer update
  unpose(b) { if (b.saved) for (const [bone, q] of b.saved) bone.quaternion.copy(q); b.saved = new Map(); }
  applyPose(b) {
    const root = b.n.root; if (!root) return;
    b.boneCache ||= {};
    const pose = { ...b.pose };
    if (b.flinch > 0) { const c = pose.chest || [0, 0, 0]; pose.chest = [c[0] - 0.35 * b.flinch, c[1], c[2] + 0.12 * b.flinch * (b.flinchSide || 1)]; }
    for (const [name, [x, y, z]] of Object.entries(pose)) {
      if (!x && !y && !z) continue;
      const bone = b.boneCache[name] ||= root.getObjectByName(name); if (!bone) continue;
      b.saved.set(bone, bone.quaternion.clone());
      bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
    }
  }

  win() {
    const S = this.story;
    this.phase = 'won'; this.round = -1; this.t = 0;
    this.bossEl.hidden = true; this.clearFx();
    S.banner('THEY\'RE ALL DOWN', 'go back to bed', 'room 15.  you\'ve earned it.');
    for (const d of this.o.roomDoors.list) if (d.r.kind === 'french' && d.target === 0) this.o.roomDoors.toggle(d, V(-3.85, 1, 2));   // the courtyard doors swing open
    this.route = 0; S.render();
  }

  // the bed: E in room 15, next to bed 1
  atBed(feet) { return this.phase === 'won' && feet.y < 2 && Math.hypot(feet.x - 27.3, feet.z - 17.6) < 1.7; }
  hint(feet) { return this.atBed(feet) ? '<span class="key">E</span>sleep' : null; }
  interact(feet) { if (!this.atBed(feet)) return false; this.sleep(); return true; }
  sleep() { this.phase = 'sleep'; this.t = 0; this.gun.visible = false; this.guideEl.hidden = true; this.ammoEl.hidden = true; }
  updateSleep(dt) {
    const t0 = this.t; this.t += dt; const at = (s) => t0 < s && this.t >= s, E = this.endEl;
    const k = Math.min(1, this.t / 1.6);           // lie down: the view sinks onto the pillow and turns up to the ceiling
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
    const ro = this.camera.position.clone(), rd = V(); this.camera.getWorldDirection(rd);
    let hitB = null, best = 40;
    const b = this.boss;
    if (b && !b.down && b.st !== 'dead') {
      const fw = V(Math.sin(b.yaw), 0, Math.cos(b.yaw));
      for (const [, y, f, r] of b.def.hit) {
        const c = b.pos.clone().addScaledVector(fw, f); c.y += y;
        const oc = c.clone().sub(ro), tt = oc.dot(rd); if (tt < 0) continue;
        const d2 = oc.lengthSq() - tt * tt; if (d2 > r * r) continue;
        const th = tt - Math.sqrt(r * r - d2); if (th < best) { best = th; hitB = b; }
      }
    }
    const col = this.o.getCollider?.();
    if (col) { const rc = this._frc ||= new THREE.Raycaster(); rc.firstHitOnly = true; rc.set(ro, rd); rc.far = best; const h = rc.intersectObject(col, false)[0]; if (h) { best = h.distance; hitB = null; } }
    const end = ro.clone().addScaledVector(rd, best), m0 = V(); this.muzzle.getWorldPosition(m0);
    const pa = this.tracer.geometry.attributes.position; pa.setXYZ(0, m0.x, m0.y, m0.z); pa.setXYZ(1, end.x, end.y, end.z); pa.needsUpdate = true;
    this.tracer.material.opacity = 0.85;
    if (hitB) { this.hurtBoss(hitB, hitB.st === 'stagger' ? 2 : 1, rd); this.puff(end, 0x5a1010, 0.12, 0.25); }
    if (this.ammo === 0) setTimeout(() => this.reload(), 200);
  }
  reload() {
    if (this.phase !== 'arena' || this.reloadT > 0 || this.ammo === MAG) return;
    this.reloadT = RELOAD; this.audio.rattle?.(); this.renderAmmo();
  }
  hurtBoss(b, dmg, dir) {
    if (b.st === 'enter' && b.t < 0.6) return;
    b.hp = Math.max(0, b.hp - dmg); b.flashT = 0.07; b.hits++;
    b.flinch = 1; b.flinchSide = dir && (dir.x * Math.cos(b.yaw) - dir.z * Math.sin(b.yaw)) > 0 ? 1 : -1;
    const a = this.audio; if (a.ctx) a.noiseHit(a.out(this.pan(b.pos), 0.2), 1400, 2, 0.06, 0.45);
    this.renderBoss();
    if (b.hp <= 0) this.defeat(b);
  }
  defeat(b) {
    b.st = 'dead'; b.t = 0; b.down = true; b.pose = {}; this.audio.thump?.(); this.o.burst?.(250);
    this.clearFx();
    const lines = { mutty: ['MUTTY IS DOWN', 'two to go'], zoya: ['DR ZOYA IS DOWN', 'one left. him.'], manju: ['MANJU IS DOWN', 'it\'s over'] }[b.def.id] || [`${b.def.name} IS DOWN`, ''];
    this.story.toast(lines[0], lines[1]);
    if (this.round < this.bosses.length - 1) { this.o.heal?.(2); setTimeout(() => this.story.toast('+2 hearts', 'catch your breath'), 1400); }
  }

  // ------------------------------------------------------------------------------------------------ projectiles
  // a lob that comes down on where you'll be in a moment (your speed, not perfect aim)
  lob(from, feet, speed, lead = 0.5) {
    const tgt = feet.clone().addScaledVector(this.pvel, lead); tgt.y = feet.y + 0.9;
    const flat = Math.hypot(tgt.x - from.x, tgt.z - from.z), T = Math.max(0.35, flat / speed);
    return V((tgt.x - from.x) / T, (tgt.y - from.y) / T + 0.5 * GRAV * T, (tgt.z - from.z) / T);
  }
  // kind: 'spit' (Mutty's pan masala) | 'cigar' (Manju's)
  throwThing(kind, from, vel) {
    const g = new THREE.Group(); g.position.copy(from);
    if (kind === 'spit') {
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), new THREE.MeshBasicMaterial({ color: 0x8a1c10 })); g.add(blob);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.spit, transparent: true, depthWrite: false, fog: false })); glow.scale.setScalar(0.32); g.add(glow);
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.15, 6), new THREE.MeshBasicMaterial({ color: 0x5a3418 })); body.rotation.x = Math.PI / 2; g.add(body);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.018, 6), new THREE.MeshBasicMaterial({ color: 0xc8a040 })); band.rotation.x = Math.PI / 2; band.position.z = 0.04; g.add(band);
      const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.ember, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })); tip.scale.setScalar(0.18); tip.position.z = -0.08; g.add(tip);
    }
    g.traverse((m) => { m.userData.noRetro = true; });
    this.scene.add(g);
    this.shots.push({ kind, obj: g, v: vel, life: 4, trail: 0, spin: V(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)) });
  }
  puff(p, color, size, life, vel = null, map = null) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: map || this.tex.smoke, color, transparent: true, depthWrite: false, fog: false, blending: map === this.tex.ember ? THREE.AdditiveBlending : THREE.NormalBlending }));
    sp.userData.noRetro = true; sp.position.copy(p); sp.scale.setScalar(size); this.scene.add(sp);
    this.fx.push({ obj: sp, life, max: life, v: vel || V(0, 0.4, 0), grow: 1.8 });
  }
  splat(p) {         // where the pan masala lands: a red stain on the ground for a while
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tex.splat, transparent: true, depthWrite: false, alphaTest: 0.05 }));
    m.rotation.set(-Math.PI / 2, 0, Math.random() * 6.28); m.position.set(p.x, this.ground + 0.012, p.z); m.scale.setScalar(rnd(0.8, 1.15)); m.userData.noRetro = true;
    this.scene.add(m); this.fx.push({ obj: m, life: 9, max: 9, decal: true, r: 0.45 });
  }
  hitsPlayer(p, feet, r) {
    const cy = Math.min(feet.y + 1.55, Math.max(feet.y + 0.2, p.y));
    return Math.hypot(p.x - feet.x, p.z - feet.z) < 0.32 + r && Math.abs(p.y - cy) < 0.35 + r;
  }
  updateShots(dt, feet) {
    const H = this.o.health;
    for (const s of [...this.shots]) {
      s.v.y -= GRAV * dt; s.obj.position.addScaledVector(s.v, dt); s.life -= dt;
      const p = s.obj.position;
      if (s.kind === 'cigar') { s.obj.lookAt(p.clone().add(s.v)); s.obj.rotateZ(s.life * 20); }
      else s.obj.rotation.set(s.obj.rotation.x + s.spin.x * dt, s.obj.rotation.y + s.spin.y * dt, 0);
      if ((s.trail -= dt) <= 0) { s.trail = 0.04; if (s.kind === 'cigar') this.puff(p, 0xb0b0b0, 0.12, 0.6); else this.puff(p, 0x7a1810, 0.06, 0.25, V(0, -0.5, 0)); }
      let done = false;
      if (this.hitsPlayer(p, feet, 0.06)) { H?.damage(1, s.kind === 'spit' ? 'mutty' : 'manju'); done = true; }
      else if (p.y <= this.ground + 0.03) {
        done = true;
        if (s.kind === 'spit') { this.splat(p); if (Math.hypot(p.x - feet.x, p.z - feet.z) < 0.7) H?.damage(1, 'mutty'); this.audio.ctx && this.audio.noiseHit(this.audio.out(this.pan(p), 0.3), 500, 1.2, 0.12, 0.35, 'lowpass'); }
        else { for (let k = 0; k < 7; k++) this.puff(p.clone().setY(this.ground + 0.05), 0xffffff, 0.12, 0.5, V(rnd(-1.5, 1.5), rnd(1, 2.6), rnd(-1.5, 1.5)), this.tex.ember); if (Math.hypot(p.x - feet.x, p.z - feet.z) < 0.7) H?.damage(1, 'manju'); this.audio.crackle?.(this.pan(p), 0.3); }
      }
      if (done || s.life <= 0) { this.scene.remove(s.obj); this.shots = this.shots.filter((x) => x !== s); }
    }
    // Zoya's sound waves: three rings rolling across the courtyard, wider the further they go
    for (const w of [...this.waves]) {
      w.d += w.speed * dt; w.obj.position.copy(w.from).addScaledVector(w.dir, w.d);
      const R = w.r0 + w.d * w.grow;
      w.obj.children.forEach((ring, i) => { ring.scale.setScalar(R * (1 - i * 0.12)); ring.material.opacity = Math.max(0, 0.75 - w.d / 26) * (1 - i * 0.25); });
      const to = V(feet.x - w.obj.position.x, feet.y + 1.0 - w.obj.position.y, feet.z - w.obj.position.z);
      const along = to.dot(w.dir), lat = to.clone().addScaledVector(w.dir, -along).length();
      if (!w.hit && Math.abs(along) < 0.45 && lat < R * 0.85) { w.hit = H?.damage(1, 'zoya'); if (w.hit) this.o.burst?.(180); }
      if (w.d > 26) { this.scene.remove(w.obj); this.waves = this.waves.filter((x) => x !== w); }
    }
    for (const f of [...this.fx]) {
      f.life -= dt; const k = f.life / f.max;
      if (f.decal) { f.obj.material.opacity = Math.min(1, k * 3); if (k > 0.1 && Math.hypot(f.obj.position.x - feet.x, f.obj.position.z - feet.z) < f.r * f.obj.scale.x) H?.damage(1, 'mutty'); }
      else { f.v.y -= (f.obj.material.map === this.tex.ember ? 6 : 0) * dt; f.obj.position.addScaledVector(f.v, dt); f.obj.scale.multiplyScalar(1 + dt * f.grow * 0.5); f.obj.material.opacity = k; }
      if (f.life <= 0) { this.scene.remove(f.obj); this.fx = this.fx.filter((x) => x !== f); }
    }
  }
  wave(from, dir, masked) {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 28), new THREE.MeshBasicMaterial({ color: i ? 0xb98cff : 0xf2e6ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      ring.position.z = -i * 0.32; ring.userData.noRetro = true; g.add(ring);
    }
    g.position.copy(from); g.lookAt(from.clone().sub(dir)); this.scene.add(g);
    this.waves.push({ obj: g, from: from.clone(), dir: dir.clone(), d: 0, speed: masked ? 6 : 8.5, r0: 0.25, grow: masked ? 0.05 : 0.09, hit: false });
  }
  whine(dur, masked) {          // Zoya charging up: a rising, wavering tone
    const ctx = this.audio.ctx; if (!ctx) return;
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(), t = ctx.currentTime;
    o.type = 'sawtooth'; o2.type = 'sine'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(masked ? 420 : 880, t + dur);
    o2.frequency.value = 7; const lfo = ctx.createGain(); lfo.gain.value = 18; o2.connect(lfo); lfo.connect(o.frequency);
    f.type = 'bandpass'; f.frequency.value = masked ? 500 : 1300; f.Q.value = 1.2;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(masked ? 0.05 : 0.12, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.08);
    o.connect(f); f.connect(g); g.connect(this.audio.master); o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
  }
  gargle(p) { const a = this.audio; if (!a.ctx) return; const o = a.out(this.pan(p), 0.2); for (let i = 0; i < 5; i++) a.noiseHit(o, 300 + Math.random() * 200, 4, 0.09, 0.3, 'bandpass', i * 0.11); }
  ptoo(p) { const a = this.audio; if (!a.ctx) return; const o = a.out(this.pan(p), 0.15); a.noiseHit(o, 900, 1.5, 0.08, 0.55); a.noiseHit(o, 220, 1, 0.14, 0.4, 'lowpass', 0.02); }

  // ------------------------------------------------------------------------------------------------ boss AI
  stepBoss(b, dir, speed, dt) {
    b.pos.x += dir.x * speed * dt; b.pos.z += dir.z * speed * dt; b.speed = speed;
    const hitEdge = b.pos.x < ARENA.x0 || b.pos.x > ARENA.x1 || b.pos.z < ARENA.z0 || b.pos.z > ARENA.z1;
    b.pos.x = THREE.MathUtils.clamp(b.pos.x, ARENA.x0, ARENA.x1); b.pos.z = THREE.MathUtils.clamp(b.pos.z, ARENA.z0, ARENA.z1);
    return hitEdge;
  }
  turn(b, yaw, dt, rate = 8) { b.yaw += angDiff(yaw, b.yaw) * Math.min(1, dt * rate); }
  // walk to a point, facing where they're going (true when there)
  walkTo(b, p, speed, dt, clip) {
    const d = V(p.x - b.pos.x, 0, p.z - b.pos.z), L = d.length();
    if (L < 0.35) return true;
    d.divideScalar(L); this.turn(b, Math.atan2(d.x, d.z), dt, 7);
    const facing = Math.cos(angDiff(Math.atan2(d.x, d.z), b.yaw));             // turn first, then go
    const sp = speed * THREE.MathUtils.clamp(facing, 0.15, 1);
    this.stepBoss(b, V(Math.sin(b.yaw), 0, Math.cos(b.yaw)), sp, dt); this.gait(b, clip, sp);
    return false;
  }
  // somewhere around you at distance lo..hi, inside the courtyard
  spotNear(feet, lo, hi, from) {
    for (let t = 0; t < 30; t++) {
      const a = Math.atan2(from.x - feet.x, from.z - feet.z) + rnd(-1.3, 1.3), r = rnd(lo, hi);
      const p = V(feet.x + Math.sin(a) * r, 0, feet.z + Math.cos(a) * r);
      if (p.x > ARENA.x0 + 1 && p.x < ARENA.x1 - 1 && p.z > ARENA.z0 + 0.8 && p.z < ARENA.z1 - 0.8) return p;
    }
    return V(THREE.MathUtils.clamp(feet.x + rnd(-8, 8), ARENA.x0 + 1, ARENA.x1 - 1), 0, THREE.MathUtils.clamp(feet.z + rnd(-5, 5), ARENA.z0 + 1, ARENA.z1 - 1));
  }
  boneWorld(b, name, out = V()) { const bone = (b.boneCache ||= {})[name] ||= b.n.root?.getObjectByName(name); return bone ? bone.getWorldPosition(out) : out.copy(b.pos).setY(b.pos.y + 1.4); }
  updateBoss(dt, feet) {
    const b = this.boss; if (!b) return;
    const n = b.n; b.t += dt; b.cd -= dt; b.speed = 0;
    this.unpose(b);
    const to = V(feet.x - b.pos.x, 0, feet.z - b.pos.z), dist = to.length(); to.normalize();
    const faceYaw = Math.atan2(to.x, to.z), rage = b.hp / b.def.hp < 0.5;
    if (b.st === 'dead') {
      const k = Math.min(1, b.t / 0.7);
      if (n.root) { if (b.def.id === 'mutty') { n.root.rotation.z = k * 1.5; n.root.position.y = b.pos.y + k * 0.15; } else n.root.rotation.x = -k * Math.PI / 2; }
      if (k < 1) n.mixer?.update(dt * (1 - k));
      for (const e of n.eyes || []) e.visible = false;
      if (b.t > 3.2 && !b.next) { b.next = true; this.startRound(this.round + 1); }
      return;
    }
    if (b.st === 'enter') {               // comes in a few metres, then fights
      const clip = b.def.id === 'mutty' ? 'Crawl' : b.def.id === 'manju' ? 'Chase' : 'Walk', sp = b.def.id === 'manju' ? 3.4 : b.def.id === 'mutty' ? 2.4 : 1.2;
      this.turn(b, faceYaw, dt, 6); this.stepBoss(b, to, sp, dt); this.gait(b, clip, sp);
      if (b.t > 2.0) { b.st = 'fight'; b.t = 0; b.cd = 0.4; b.goal = null; }
    } else this[`ai_${b.def.ai}`](b, dt, feet, to, dist, faceYaw, rage);
    // nobody stands inside you: they stop at arm's length
    const sx = b.pos.x - feet.x, sz = b.pos.z - feet.z, sd = Math.hypot(sx, sz), keep = b.def.id === 'mutty' ? 0.85 : 0.75;
    if (sd < keep) { const k = sd > 1e-3 ? keep / sd : 0; b.pos.x = feet.x + (k ? sx * k : -to.x * keep); b.pos.z = feet.z + (k ? sz * k : -to.z * keep); }
    // a faint red tint and a flinch when you hit them (not a glow)
    if (b.flashT > 0) { b.flashT -= dt; b.mats.forEach((m) => { m.emissive.setRGB(0.5, 0.05, 0.03); m.emissiveIntensity = 0.5; }); b.tinted = true; }
    else if (b.tinted) { b.mats.forEach((m, i) => { m.emissive.copy(b.base[i][0]); m.emissiveIntensity = b.base[i][1]; }); b.tinted = false; }
    b.flinch = N(b.flinch - dt * 6);
    if (n.root) { n.root.position.copy(b.pos); n.root.rotation.y = b.yaw; }
    n.pos.copy(b.pos); n.yaw = b.yaw;
    if (!b.speed && ['Walk', 'Chase', 'Crawl'].includes(b.clip)) this.gait(b, b.def.id === 'mutty' ? (b.st === 'rear' ? 'StandIdle' : 'Idle') : 'Idle');   // standing still: stop walking on the spot
    n.mixer?.update(dt);
    this.applyPose(b);
    if (b.def.id === 'manju' && n.eyes) for (const e of n.eyes) { const hot = b.st === 'stare' || b.st === 'charge'; e.visible = true; e.material.opacity = hot ? 1 : 0.45; e.scale.setScalar((hot ? 0.18 : 0.05) / 1.23); }
  }
  contact(b, dist, dmg, src) { return dist < 0.95 ? this.o.health?.damage(dmg, src) : false; }

  // Mutty: crawls round to a spot 5-9 m off, rears up and gargles (the tell), spits pan masala at you in an arc; three
  // gobs at once below half health. Get within 3 m and he coils and lunges instead.
  ai_mutty(b, dt, feet, to, dist, faceYaw, rage) {
    switch (b.st) {
      case 'fight': {
        if (dist < 3.2 && b.cd <= 0) { b.st = 'coil'; b.t = 0; this.gait(b, 'Attack'); this.audio.muttyScuttle?.(this.pan(b.pos), 0.1, 0.6); break; }
        b.goal ||= this.spotNear(feet, 5, 9, b.pos);
        const there = this.walkTo(b, b.goal, rage ? 3.6 : 3.0, dt, 'Crawl');
        if ((b.stepT = (b.stepT || 0) - dt) <= 0 && b.speed > 0.5) { b.stepT = 0.3; this.audio.muttyScuttle?.(this.pan(b.pos), Math.min(1, dist / 16), 0.3); }
        if (this.contact(b, dist, 1, 'mutty')) this.audio.muttyBite?.(this.pan(b.pos));
        if (there || b.t > 3.2) { b.goal = null; b.st = 'rear'; b.t = 0; this.gait(b, 'StandIdle'); this.gargle(b.pos); }
        break;
      }
      case 'rear': {                      // up on his hands, head back, gargling
        this.turn(b, faceYaw, dt, 10);
        const wind = rage ? 0.6 : 0.8, k = Math.min(1, b.t / wind);
        b.pose = { head: [-0.7 * k, 0, 0], neck: [-0.3 * k, 0, 0] };
        if (b.t > wind) {
          b.pose = { head: [0.45, 0, 0], neck: [0.2, 0, 0] };
          const mouth = this.boneWorld(b, 'head').addScaledVector(V(Math.sin(b.yaw), 0, Math.cos(b.yaw)), 0.15);
          const shots = rage ? [-0.3, 0, 0.3] : [0];
          for (const a of shots) { const v = this.lob(mouth, feet, 9, 0.5); v.applyAxisAngle(V(0, 1, 0), a); this.throwThing('spit', mouth, v); }
          this.ptoo(b.pos);
          b.st = 'recover'; b.t = 0;
        }
        break;
      }
      case 'recover':
        b.pose = { head: [0.45 * N(1 - b.t / 0.3), 0, 0] };
        if (b.t > (rage ? 0.45 : 0.7)) { b.st = 'fight'; b.t = 0; }
        break;
      case 'coil':
        this.turn(b, faceYaw, dt, 14);
        if (b.t > (rage ? 0.35 : 0.5)) { b.st = 'lunge'; b.t = 0; b.dir = to.clone(); b.bit = false; this.gait(b, 'Crawl', 9); }
        break;
      case 'lunge':
        this.stepBoss(b, b.dir, 9, dt); this.gait(b, 'Crawl', 9);
        if (!b.bit && dist < 1.1) { b.bit = this.o.health?.damage(1, 'mutty'); if (b.bit) this.audio.muttyBite?.(this.pan(b.pos)); }
        if (b.t > 0.4) { b.st = 'stunned'; b.t = 0; this.gait(b, 'Idle'); }
        break;
      case 'stunned':
        if (b.t > (rage ? 0.7 : 1.0)) { b.st = 'fight'; b.t = 0; b.cd = rage ? 1.8 : 2.6; }
        break;
    }
  }

  // Dr Zoya: walks (facing where she's going) to a new spot 7-12 m off, turns to you, tilts her head back while a whine
  // builds at her mouth, then snaps forward and a sound wave rolls out at you. Two in a row below half health.
  ai_zoya(b, dt, feet, to, dist, faceYaw, rage) {
    const masked = !!this.story.zoyaMasked;
    switch (b.st) {
      case 'fight': {
        b.goal ||= this.spotNear(feet, 7, 12, b.pos);
        const there = this.walkTo(b, b.goal, 1.5, dt, 'Walk');
        if (dist < 1.3 && this.contact(b, dist, 1, 'zoya')) this.knock(to, 1.4);
        if (there || b.t > 4) { b.goal = null; b.st = 'aim'; b.t = 0; this.gait(b, 'Idle'); }
        break;
      }
      case 'aim':
        this.turn(b, faceYaw, dt, 9);
        if (b.t > 0.3) { b.st = 'charge'; b.t = 0; b.chargeT = masked ? 1.3 : rage ? 0.8 : 1.05; this.whine(b.chargeT, masked); this.gait(b, 'Spot'); }
        break;
      case 'charge': {                    // head back, chest back, light gathering at her mouth
        this.turn(b, faceYaw, dt, 6);
        const k = Math.min(1, b.t / b.chargeT);
        b.pose = { head: [-0.6 * k, 0, 0], neck: [-0.25 * k, 0, 0], chest: [-0.18 * k, 0, 0] };
        const mouth = this.boneWorld(b, 'head').addScaledVector(V(Math.sin(b.yaw), 0, Math.cos(b.yaw)), 0.14); mouth.y -= 0.04;
        this.chargeGlowAt(mouth, (masked ? 0.18 : 0.3) * (0.3 + k) * (0.9 + Math.random() * 0.2));
        if ((b.inT = (b.inT || 0) - dt) <= 0) { b.inT = 0.07; const off = V(rnd(-1, 1), rnd(-0.6, 0.8), rnd(-1, 1)).normalize().multiplyScalar(0.7); this.puff(mouth.clone().add(off), 0xd9b8ff, 0.07, 0.18, off.multiplyScalar(-3.6), this.tex.charge); }
        if (b.t > b.chargeT) { b.mouth = mouth; b.st = 'shout'; b.t = 0; b.shots = rage && !masked ? 2 : 1; this.release(b, feet, masked); }
        break;
      }
      case 'shout':
        b.pose = { head: [0.35 * N(1 - b.t / 0.35), 0, 0], chest: [0.1 * N(1 - b.t / 0.35), 0, 0] };
        this.chargeGlowAt(null);
        if (b.shots > 1 && b.t > 0.4) { b.shots--; b.t = 0; this.release(b, feet, masked); }
        else if (b.t > 0.6) { b.st = 'fight'; b.t = 0; this.gait(b, 'Walk'); }
        break;
    }
  }
  release(b, feet, masked) {
    const aim = V(feet.x, feet.y + 1.0, feet.z).addScaledVector(this.pvel, 0.35), dir = aim.sub(b.mouth).normalize();
    this.wave(b.mouth, dir, masked);
    this.audio.zoyaShout?.(this.pan(b.pos));
    if (!masked && Math.random() < 0.4) { const v = this.o.voices; v?.play?.(v.pick?.('zoya', ['zoya_1', 'zoya_2', 'zoya_3']), b.pos.clone(), { listener: this.o.listener(), gain: 1.4, ref: 6 }); }
  }
  chargeGlowAt(p, size = 0.3) {
    if (!this.chargeGlow) { this.chargeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.charge, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })); this.chargeGlow.userData.noRetro = true; this.scene.add(this.chargeGlow); }
    this.chargeGlow.visible = !!p; if (p) { this.chargeGlow.position.copy(p); this.chargeGlow.scale.setScalar(size); }
  }

  // Manju: runs at you; at 6-11 m he stops, pulls his arm back (the tell) and throws a lit cigar (three below half
  // health). Every few seconds his eyes flare and he charges in a straight line: two hearts and a shove if he hits,
  // stunned (double damage) if he slams into the edge of the courtyard.
  ai_manju(b, dt, feet, to, dist, faceYaw, rage) {
    b.throwCd = (b.throwCd ?? 1.2) - dt;
    switch (b.st) {
      case 'fight': {
        const sp = rage ? 4.6 : 3.9;
        this.turn(b, faceYaw, dt, 7);
        if (dist > 1.6) { this.stepBoss(b, V(Math.sin(b.yaw), 0, Math.cos(b.yaw)), sp, dt); this.gait(b, 'Chase', sp); }
        if ((b.stepT = (b.stepT || 0) - dt) <= 0 && b.speed > 0) { b.stepT = 0.3; this.audio.slapAt?.(this.pan(b.pos), Math.min(1, dist / 20), 0.5); }
        if (this.contact(b, dist, 1, 'manju')) this.knock(to, 1.8);
        if (b.cd <= 0 && dist > 3) { b.st = 'stare'; b.t = 0; this.gait(b, 'Stare'); this.audio.stareSting?.(); break; }
        if (b.throwCd <= 0 && dist > 5.5 && dist < 13) { b.st = 'windup'; b.t = 0; this.gait(b, 'Idle'); }
        break;
      }
      case 'windup': {                    // right arm back over the shoulder
        this.turn(b, faceYaw, dt, 10);
        const w = rage ? 0.4 : 0.55, k = Math.min(1, b.t / w);
        b.pose = { upperArmR: [-2.2 * k, 0, 0.35 * k], foreArmR: [-0.9 * k, 0, 0], chest: [0, 0.35 * k, 0] };
        if (b.t > w) { b.st = 'throw'; b.t = 0; b.thrown = false; }
        break;
      }
      case 'throw': {                     // and over: the cigar leaves his hand on the way down
        const k = Math.min(1, b.t / 0.16);
        b.pose = { upperArmR: [-2.2 + 3.0 * k, 0, 0.35 * (1 - k)], foreArmR: [-0.9 * (1 - k), 0, 0], chest: [0.15 * k, 0.35 - 0.7 * k, 0] };
        if (!b.thrown && b.t > 0.07) {
          b.thrown = true;
          const hand = this.boneWorld(b, 'handR');
          for (const a of rage ? [-0.22, 0, 0.22] : [0]) { const v = this.lob(hand, feet, 12, 0.45); v.applyAxisAngle(V(0, 1, 0), a); this.throwThing('cigar', hand, v); }
          this.audio.ctx && this.audio.noiseHit(this.audio.out(this.pan(b.pos), 0.2), 1200, 0.8, 0.12, 0.25, 'bandpass');
        }
        if (b.t > 0.45) { b.st = 'fight'; b.t = 0; b.throwCd = rage ? rnd(1.6, 2.4) : rnd(2.4, 3.4); }
        break;
      }
      case 'stare':
        this.turn(b, faceYaw, dt, 12);
        if (b.t > (rage ? 0.6 : 0.85)) { b.st = 'charge'; b.t = 0; b.dir = to.clone(); b.hitP = false; }
        break;
      case 'charge': {
        const sp = rage ? 9.5 : 8.5, edge = this.stepBoss(b, b.dir, sp, dt); this.gait(b, 'Chase', sp);
        b.pose = { chest: [0.25, 0, 0] };              // leaning into it
        if ((b.stepT = (b.stepT || 0) - dt) <= 0) { b.stepT = 0.16; this.audio.slapAt?.(this.pan(b.pos), Math.min(1, dist / 20), 0.75); }
        if (!b.hitP && dist < 1.2 && this.o.health?.damage(2, 'manju')) { b.hitP = true; this.knock(b.dir, 3.2); this.o.burst?.(200); }
        if (edge) { b.st = 'stagger'; b.t = 0; this.gait(b, 'Idle'); this.audio.thump?.(); this.story.toast('he hit the wall', 'shoot him: double damage'); }
        else if (b.t > 1.5) { b.st = 'recover'; b.t = 0; this.gait(b, 'Idle'); }
        break;
      }
      case 'stagger':
        b.pose = { head: [0.5 * Math.sin(b.t * 9) * N(1 - b.t / 1.6), 0.3, 0], chest: [0.35, 0, 0.15 * Math.sin(b.t * 7)] };
        if (b.t > 1.6) { b.st = 'fight'; b.t = 0; b.cd = rage ? rnd(3, 4) : rnd(5, 6.5); }
        break;
      case 'recover':
        this.turn(b, faceYaw, dt, 5);
        if (b.t > (rage ? 0.35 : 0.7)) {
          if (rage && b.hp / b.def.hp < 0.25 && !b.double) { b.double = true; b.st = 'stare'; b.t = 0.3; this.gait(b, 'Stare'); this.audio.stareSting?.(); }
          else { b.double = false; b.st = 'fight'; b.t = 0; b.cd = rage ? rnd(3.2, 4.4) : rnd(5, 7); }
        }
        break;
    }
  }
  knock(dir, m) { this.o.push?.(dir.x * m, dir.z * m); }
  pan(p) {
    const f = V(); this.camera.getWorldDirection(f);
    const r = V(-f.z, 0, f.x).normalize(), to = p.clone().sub(this.camera.position).setY(0).normalize();
    return Math.max(-1, Math.min(1, to.dot(r)));
  }
  clampPlayer(pos) {
    if (this.phase !== 'arena') return;
    pos.x = THREE.MathUtils.clamp(pos.x, ARENA.x0 - 0.8, ARENA.x1 + 0.8); pos.z = THREE.MathUtils.clamp(pos.z, ARENA.z0 - 0.8, ARENA.z1 + 0.8);
  }

  // ------------------------------------------------------------------------------------------------ per frame
  // ctx: { feet, safe }; runs while you're playing (not paused, not on the death screen)
  update(dt, ctx) {
    if (dt > 0 && this.pprev) { const v = V(ctx.feet.x - this.pprev.x, 0, ctx.feet.z - this.pprev.z).divideScalar(dt); this.pvel.lerp(v.clampLength(0, 8), Math.min(1, dt * 6)); }
    this.pprev = ctx.feet.clone();
    if (this.phase === 'chase') this.updateChase(dt, ctx);
    else if (this.phase === 'capture') this.updateCapture(dt);
    else if (this.phase === 'sleep') this.updateSleep(dt);
    else if (this.phase === 'arena') this.updateArena(dt, ctx);
    // gun: kick, reload dip, walk sway
    this.gun.visible = this.armed || (this.phase === 'won' && this.story.sel === 5);
    this.fireT = N(this.fireT - dt);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.visible = false; this.flashLight.intensity = 0; } }
    this.tracer.material.opacity = N(this.tracer.material.opacity - dt * 14);
    this.kick = N((this.kick || 0) - dt * 9);
    this.swayT = (this.swayT || 0) + dt * Math.min(1, this.pvel.length() / 3) * 9;
    const sw = Math.min(1, this.pvel.length() / 3), sx = Math.sin(this.swayT) * 0.012 * sw, sy = Math.abs(Math.cos(this.swayT)) * 0.01 * sw;
    const rl = this.reloadT > 0 ? Math.sin(Math.min(1, 1 - this.reloadT / RELOAD) * Math.PI) : 0;
    this.gun.position.set(0.15 + sx, -0.15 - sy - rl * 0.1, -0.32 + this.kick * 0.04); this.gun.rotation.set(this.kick * 0.25 + rl * 0.7, 0.1, rl * 0.35);
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { this.ammo = MAG; this.renderAmmo(); } }
    if (this.trigger && this.armed) this.fire();
    this.updateGuide(ctx);
  }
  updateArena(dt, ctx) {
    const t0 = this.t; this.t += dt; const at = (s) => t0 < s && this.t >= s, S = this.story;
    this.flood.forEach((l, i) => { if (at(0.5 + i * 0.4)) { this.audio.slam?.(this.pan(l.position)); this.o.burst?.(90); } l.intensity = this.t > 0.5 + i * 0.4 ? 18 * (0.94 + Math.random() * 0.06) : 0; });
    if (at(1.0)) S.banner('THE COURTYARD', 'win, or get expelled', 'no way out until they\'re all down.');
    if (at(3.4)) S.dialog('BRO.  *CATCH.*', 'COWSHIT KOMYNINI', { face: 'komynini', blip: 210, speed: 30, hold: 1800 });
    if (at(4.6)) { S.giveGun(); this.audio.pickup?.() ?? this.audio.tick?.(); S.toast('a gun?!', '[click] shoot   [R] reload   your hearts are full'); }
    if (at(6.8) && this.round < 0) this.startRound(0);
    if (this.round >= 0) this.updateBoss(dt, ctx.feet);
    this.updateShots(dt, ctx.feet);
    this.o.chars().manju.alert = this.round >= 0 ? 0.55 : 0;       // the chase music under the fight
    this.renderAmmo();
  }
  // died in the courtyard (or during the chase): what main's Try again does next
  retry() {
    if (this.phase === 'arena') {
      this.ammo = MAG; this.reloadT = 0; this.trigger = false; this.clearFx();
      this.o.teleport(SPAWN.x, this.ground ?? 0, SPAWN.z, SPAWN.lx, SPAWN.lz);
      if (this.round >= 0) {
        const r = this.round, b = this.bosses[r];
        if (b.down) { if (!b.next) { b.next = true; this.startRound(r + 1); } }       // you went down just after he did
        else { if (b.n?.root) b.n.root.rotation.set(0, b.yaw, 0); this.startRound(r); }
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
    const f = V(); this.camera.getWorldDirection(f); f.y = 0; f.normalize();
    const r = V(-f.z, 0, f.x), tx = target[0] - feet.x, tz = target[1] - feet.z;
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
