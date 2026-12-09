// The other players in the world: a body each, moved smoothly from their network updates, with a name tag in
// their colour and their torch.
//
// Bodies: until the real player models land (src/players.js from the character pipeline: 12 GLBs, one per slot),
// each peer is a simple blocky student in their signature colour with swinging limbs. Anything that offers the same
// small interface can replace makeBody():
//   body = { root: Object3D, set(state), update(dt), dispose() }
//   state = { speed, crouch, airborne, torchOn, action, pitch }      (action: '' | 'hide' | 'caught' | 'wave' | ...)
import * as THREE from 'three';

// one signature colour per player slot (the real models will reuse these: name tag, map dot, torch tint)
export const COLOURS = ['#ff4d4d', '#ffa53a', '#ffe14a', '#7be05a', '#2fd0a8', '#3ab8ff', '#5a6dff', '#b05aff', '#ff5ad2', '#ffffff', '#9a7a5a', '#40e0ff'];
export const colourOf = (slot) => COLOURS[((slot % 12) + 12) % 12];
const SKIN = [0x8d5a3b, 0xc68a60, 0x6e4329, 0xa8704a, 0xd9a27a, 0x5a3622];
const DELAY = 0.16;                 // render others this far in the past, so there are always two updates to blend (10 a second)
const TAG_RANGE = 12;

export class Peers {
  // o: { scene, camera, retro, getCollider(), listener() }
  constructor(o) {
    this.o = o; this.list = new Map();
    // a few torch lights shared by the nearest peers with their torch on (made now, so the light count never changes
    // and nothing recompiles mid-game)
    this.torches = Array.from({ length: 3 }, () => {
      const l = new THREE.SpotLight(0xffe2b8, 0, 18, 0.48, 0.7, 1.0); l.target = new THREE.Object3D();
      o.scene.add(l, l.target); return l;
    });
    this.rc = new THREE.Raycaster(); this.rc.firstHitOnly = true; this.tagT = 0;
    // name tags are on-screen labels, not sprites, so the retro filter doesn't wash their colour out
    this.layer = document.createElement('div'); this.layer.id = 'peertags'; document.body.appendChild(this.layer);
  }
  // roster: [{ id, name, slot }]; anyone not in it is removed
  sync(roster, myId) {
    const keep = new Set();
    for (const r of roster) { if (r.id === myId) continue; keep.add(r.id); if (!this.list.has(r.id)) this.add(r); else this.list.get(r.id).rename(r.name); }
    for (const id of [...this.list.keys()]) if (!keep.has(id)) this.remove(id);
  }
  add(r) {
    const p = new Peer(r, this.o, this.layer); this.list.set(r.id, p); return p;
  }
  remove(id) { const p = this.list.get(id); if (!p) return; p.dispose(); this.list.delete(id); }
  clear() { for (const id of [...this.list.keys()]) this.remove(id); }
  get(id) { return this.list.get(id); }
  // a state message {id, p, yaw, ...}
  state(m) { this.list.get(m.id)?.push(m); }
  update(dt) {
    const now = performance.now() / 1000;
    for (const p of this.list.values()) p.update(dt, now);
    // name tags: within range and not behind a wall (checked a few times a second)
    this.tagT -= dt;
    if (this.tagT <= 0) {
      this.tagT = 0.2;
      const cam = this.o.camera.position, col = this.o.getCollider?.();
      for (const p of this.list.values()) {
        const head = p.head(), d = head.distanceTo(cam);
        const forced = !!this.forced?.has(p.id);            // hide and seek's highlight item: everyone, anywhere
        let show = p.root.visible && d < TAG_RANGE && !p.hideTag;
        if (show && col) { this.rc.set(cam, head.clone().sub(cam).normalize()); this.rc.far = d - 0.3; show = this.rc.intersectObject(col, false).length === 0; }
        p.tagOk = show || forced; p.tag.classList.toggle('reveal', forced);
      }
    }
    const W = innerWidth, H = innerHeight, v = new THREE.Vector3();
    for (const p of this.list.values()) {
      p.head(v); v.y += 0.38; v.project(this.o.camera);
      const on = p.tagOk && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      p.tag.style.display = on ? '' : 'none';
      if (on) p.tag.style.transform = `translate(${((v.x + 1) / 2 * W).toFixed(0)}px, ${((1 - v.y) / 2 * H).toFixed(0)}px) translate(-50%, -100%)`;
    }
    // torches: the nearest three peers with theirs on
    const cam = this.o.camera.position;
    const lit = [...this.list.values()].filter((p) => p.root.visible && p.cur.torchOn).sort((a, b) => a.root.position.distanceToSquared(cam) - b.root.position.distanceToSquared(cam));
    this.torches.forEach((l, i) => {
      const p = lit[i];
      if (!p) { l.intensity = 0; return; }
      const hand = p.hand(); l.position.copy(hand);
      const dir = new THREE.Vector3(Math.sin(p.yaw) * Math.cos(p.pitch), -Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
      l.target.position.copy(hand).addScaledVector(dir, 6); l.color.set(p.colour).lerp(new THREE.Color(0xffe2b8), 0.75);
      l.intensity = 5.5;
    });
  }
}

class Peer {
  constructor(r, o, layer) {
    this.o = o; this.layer = layer; this.id = r.id; this.slot = r.slot; this.name = r.name; this.colour = colourOf(r.slot);
    this.buf = []; this.cur = { speed: 0, crouch: 0, airborne: false, torchOn: false, action: '', pitch: 0 };
    this.yaw = 0; this.pitch = 0; this.hideTag = false;
    this.body = makeBody(r.slot, this.colour);
    this.root = this.body.root; this.root.visible = false;
    o.retro?.apply?.(this.root);
    this.tag = document.createElement('div'); this.tag.className = 'ptag'; this.tag.style.setProperty('--c', this.colour); this.tag.textContent = r.name; this.tag.style.display = 'none';
    layer.appendChild(this.tag); this.tagOk = false;
    o.scene.add(this.root);
  }
  rename(name) { if (name !== this.name) { this.name = name; this.tag.textContent = name; } }
  push(m) {
    if (!Array.isArray(m.p)) return;
    this.buf.push({ t: performance.now() / 1000, x: m.p[0], y: m.p[1], z: m.p[2], yaw: m.yaw || 0, pitch: m.pi || 0, m });
    if (this.buf.length > 20) this.buf.shift();
    if (!this.root.visible && !m.gone) { this.root.visible = true; this.root.position.set(m.p[0], m.p[1], m.p[2]); this.yaw = m.yaw || 0; }
  }
  update(dt, now) {
    const b = this.buf; if (!b.length) return;
    const rt = now - DELAY;
    let a = b[0], c = b[b.length - 1];
    for (let i = 0; i < b.length - 1; i++) if (b[i].t <= rt && b[i + 1].t >= rt) { a = b[i]; c = b[i + 1]; break; }
    const k = c.t > a.t ? THREE.MathUtils.clamp((rt - a.t) / (c.t - a.t), 0, 1) : 1;
    // too far behind (a stall): catch up rather than walk through walls slowly
    const tgt = new THREE.Vector3(a.x + (c.x - a.x) * k, a.y + (c.y - a.y) * k, a.z + (c.z - a.z) * k);
    if (tgt.distanceTo(this.root.position) > 4) this.root.position.copy(tgt); else this.root.position.lerp(tgt, Math.min(1, dt * 20));
    let dy = c.yaw - a.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    this.yaw = a.yaw + dy * k; this.pitch = a.pitch + (c.pitch - a.pitch) * k;
    this.root.rotation.y = this.yaw;
    const m = c.m;
    this.cur = { speed: m.sp || 0, crouch: m.cr ? 1 : 0, airborne: !!m.air, torchOn: !!m.tr, action: m.act || '', pitch: this.pitch };
    this.root.visible = !m.gone;              // in a cupboard, invisible, spectating...
    this.hideTag = !!m.notag;
    this.body.set(this.cur); this.body.update(dt);
  }
  head(out = new THREE.Vector3()) { return out.copy(this.root.position).setY(this.root.position.y + (this.cur.crouch ? 1.15 : 1.65)); }
  hand(out = new THREE.Vector3()) {
    const r = this.root, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return out.set(r.position.x + c * -0.25 + s * 0.3, r.position.y + (this.cur.crouch ? 0.9 : 1.3), r.position.z - s * -0.25 + c * 0.3);
  }
  dispose() { this.o.scene.remove(this.root); this.body.dispose(); this.tag.remove(); }
}

// ---------------------------------------------------------------------------------------------- placeholder body
// A blocky student about 1.72 m tall: trackpants, a hoodie in their colour, skin head with hair, limbs on pivots that
// swing with speed. Actions: 'wave', 'caught', 'under' (lying under a bed), 'hide' (crouched). Faces +Z, origin at the feet.
function makeBody(slot, colour) {
  const root = new THREE.Group(), lean = new THREE.Group(); root.add(lean);
  const M = (c) => new THREE.MeshLambertMaterial({ color: c });
  const top = M(new THREE.Color(colour)); top.emissive = new THREE.Color(colour).multiplyScalar(0.22);   // reads in the dark
  const pants = M(0x22252b), skin = M(SKIN[slot % SKIN.length]), hair = M(0x141110), shoe = M(0xe8e8e8);
  const box = (parent, w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; };
  const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const hips = pivot(lean, 0, 0.92, 0);
  box(hips, 0.36, 0.14, 0.22, pants, 0, 0, 0);
  const torso = pivot(hips, 0, 0.06, 0);
  box(torso, 0.42, 0.54, 0.25, top, 0, 0.28, 0);
  box(torso, 0.3, 0.16, 0.06, top, 0, 0.12, 0.14);                                  // hoodie pocket
  const neck = pivot(torso, 0, 0.58, 0);
  const head = pivot(neck, 0, 0.04, 0);
  box(head, 0.23, 0.26, 0.24, skin, 0, 0.13, 0);
  box(head, 0.25, 0.08 + (slot % 3) * 0.03, 0.26, hair, 0, 0.27 + (slot % 3) * 0.012, -0.01);   // hair, a bit different per slot
  box(head, 0.2, 0.04, 0.02, M(0x0b0b0b), 0, 0.16, 0.125);                           // brow line / eyes
  const limbs = {};
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const arm = limbs['arm' + side] = pivot(torso, sx * 0.27, 0.52, 0);
    box(arm, 0.12, 0.3, 0.13, top, 0, -0.15, 0);
    const fore = limbs['fore' + side] = pivot(arm, 0, -0.3, 0);
    box(fore, 0.11, 0.28, 0.12, top, 0, -0.13, 0); box(fore, 0.09, 0.09, 0.09, skin, 0, -0.31, 0);
    const leg = limbs['leg' + side] = pivot(hips, sx * 0.1, -0.05, 0);
    box(leg, 0.15, 0.44, 0.17, pants, 0, -0.22, 0);
    const shin = limbs['shin' + side] = pivot(leg, 0, -0.44, 0);
    box(shin, 0.14, 0.4, 0.16, pants, 0, -0.2, 0); box(shin, 0.15, 0.08, 0.27, shoe, 0, -0.43, 0.05);
  }
  // the torch in the right hand (glows when on)
  const torchMat = new THREE.MeshBasicMaterial({ color: 0x333333 });
  const torch = box(limbs.foreR, 0.05, 0.05, 0.16, torchMat, 0, -0.32, 0.08);
  torch.userData.noRetro = true;
  let t = 0, st = { speed: 0, crouch: 0, airborne: false, torchOn: false, action: '', pitch: 0 }, crouchK = 0, swingK = 0;
  return {
    root,
    set(s) { st = s; },
    update(dt) {
      const run = st.speed > 3.2;
      t += dt * (st.speed > 0.3 ? 2.2 + st.speed * 1.35 : 0);
      swingK += ((st.speed > 0.3 ? Math.min(1, st.speed / 2.5) : 0) - swingK) * Math.min(1, dt * 8);
      crouchK += ((st.crouch || st.action === 'hide' ? 1 : 0) - crouchK) * Math.min(1, dt * 8);
      const sw = Math.sin(t) * swingK * (run ? 0.9 : 0.55);
      limbs.legL.rotation.x = sw - crouchK * 1.1; limbs.legR.rotation.x = -sw - crouchK * 1.1;
      limbs.shinL.rotation.x = Math.max(0, -Math.sin(t)) * swingK * (run ? 1.2 : 0.6) + crouchK * 1.9;
      limbs.shinR.rotation.x = Math.max(0, Math.sin(t)) * swingK * (run ? 1.2 : 0.6) + crouchK * 1.9;
      limbs.armL.rotation.x = -sw * 0.8; limbs.foreL.rotation.x = -0.25 - swingK * (run ? 0.9 : 0.3);
      // right arm: holds the torch out front when it's on
      const tr = st.torchOn ? 1 : 0;
      limbs.armR.rotation.x = sw * 0.8 * (1 - tr) + tr * (-1.15 - st.pitch * 0.8); limbs.foreR.rotation.x = -0.25 * (1 - tr) - swingK * (run ? 0.9 : 0.3) * (1 - tr);
      if (st.action === 'wave') { limbs.armL.rotation.z = 2.6 + Math.sin(t * 3 + performance.now() / 120) * 0.3; } else limbs.armL.rotation.z = 0;
      hips.position.y = 0.92 - crouchK * 0.38 + (st.speed > 0.3 ? Math.abs(Math.cos(t)) * 0.03 * swingK : 0);
      torso.rotation.x = crouchK * 0.35 + (run ? 0.18 : 0);
      head.rotation.x = THREE.MathUtils.clamp(st.pitch, -0.8, 0.8) - crouchK * 0.2;
      torchMat.color.setHex(st.torchOn ? 0xfff1c8 : 0x333333);
      // caught: a lean back; under a bed: flat on the back, centred on the bed
      const under = st.action === 'under';
      lean.rotation.x = under ? -Math.PI / 2 : st.action === 'caught' ? -1.3 : 0;
      lean.position.set(0, under ? 0.11 : 0, under ? 0.85 : 0);
    },
    dispose() { root.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); } }); },
  };
}
