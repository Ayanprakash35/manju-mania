// Hide and seek (multiplayer mode). The server (server/room.js) owns the stages, the clock, who seeks and who's caught,
// item pickups and cupboard places; this file is everything you see and do:
//
//   pick   (player seekers only) everyone in the main courtyard, no way out; Mutty crawls after people and whoever he
//          bites first is the seeker (two with 7+ players). The host's browser runs Mutty.
//   hide   30 s: hiders scatter; seekers wait in the courtyard, blind, counting.
//   seek   7:00. Seekers tag hiders (click, within reach) or open the cupboard they're in (E). With NPC seekers
//          (NPCs / Both / Infected) Manju, Mutty and Zoya hunt too, run by the host and shown to everyone; anything
//          that would have caught you in the story catches you here. Infected: whoever gets caught seeks too.
//   end    results, then back to the lobby.
// Caught players spectate (click / space for the next player). Items lie all over the building (walk over to pick
// up, 1-3 to use): speed boost, bear trap (anyone but its owner gets stuck), invisible 5 s (hiders), the map
// (hiders), highlight everyone (seekers). Every bedroom's steel almirahs are cupboards: E to get in / out, one
// person each, loud doors, a cooldown, and after 15 s inside the seekers are told where you are. Under a bed hides
// you from the NPCs only.
//
// main.js hooks (all only in this mode): begin(), update() each frame, decorate(local) before sending your state,
// interact() on E, click() on mouse down, frozen / speedMul for movement, clamp(pos), npcs() on the host, npcCaught().
import * as THREE from 'three';

const ARENA = { x0: -24.4, x1: 19.0, z0: 3.6, z1: 15.6 };     // the open middle of the main courtyard
const YARD = { x: -3.5, z: 9.6 };
const REACH = 1.8, CUP_ALERT = 15, CUP_REALERT = 10, CUP_CD = 8;
const KINDS = {
  speed: { name: 'speed boost', who: 'both', secs: 6, w: 3 },
  trap: { name: 'bear trap', who: 'both', w: 3 },
  invis: { name: 'invisible', who: 'hider', secs: 5, w: 2 },
  map: { name: 'map', who: 'hider', w: 1.5 },
  reveal: { name: 'highlight', who: 'seeker', secs: 6, w: 2 },
};
const ART = {     // 12x12, one colour per icon plus white highlights
  speed: ['............', '.....##.....', '....###.....', '...###......', '..#######...', '.......###..', '......###...', '.....###....', '....###.....', '....##......', '............', '............'],
  trap: ['............', '.#.#.#.#.#..', '.#########..', '##.......##.', '#.........#.', '#....#....#.', '#.........#.', '##.......##.', '.#########..', '.#.#.#.#.#..', '............', '............'],
  invis: ['............', '...######...', '..#......#..', '.#..#..#..#.', '.#........#.', '.#.######.#.', '.#........#.', '.#.#.##.#.#.', '.##.#..#.##.', '............', '............', '............'],
  map: ['............', '.##########.', '.#...#....#.', '.#...#.##.#.', '.#####.##.#.', '.#........#.', '.#.###.####.', '.#.#.#....#.', '.#.#.###..#.', '.##########.', '............', '............'],
  reveal: ['............', '............', '....####....', '..##....##..', '.#...##...#.', '#...####...#', '#...####...#', '.#...##...#.', '..##....##..', '....####....', '............', '............'],
};
const COL = { speed: '#5ad7ff', trap: '#c9c9c9', invis: '#b98cff', map: '#ffd24a', reveal: '#ff5a4a' };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class HideSeek {
  // o: { mp, scene, camera, audio, story, chars() -> { manju, mutty, zoya }, nav(), getCollider(), feet(), teleport(),
  //      retro, setTorch(v) }
  constructor(o) {
    this.o = o; this.mp = o.mp; this.net = o.mp.net; this.active = false;
    this.ui();
    const n = this.net;
    // the server's messages for this match start right away, while everyone is still on the click-to-play screen:
    // keep them until you're in, then play them back
    this.armed = false; this.queue = [];
    const on = (t, f) => n.on(t, (m) => { if (this.active) f(m); else if (this.armed) this.queue.push(() => f(m)); });
    n.on('start', (m) => { this.armed = m.mode === 'hide'; this.queue = []; });
    n.on('lobby', () => { this.armed = false; this.reset(); });
    n.on('close', () => { this.armed = false; this.reset(); });
    on('stage', (m) => this.onStage(m));
    on('picked', (m) => this.onPicked(m));
    on('items', (m) => this.setItems(m.list));
    on('claimed', (m) => this.onClaimed(m));
    on('caught', (m) => this.onCaught(m));
    on('cup', (m) => this.onCup(m));
    on('end', (m) => this.onEnd(m));
    on('ev', (m) => this.onEv(m));
    n.on('npc', (m) => { if (this.active) this.npcState = m.l; });
    n.on('host', () => this.active && this.onHostChange());
    n.on('left', () => this.active && this.renderHud());
    this.peek = { yaw: 0, pitch: 0 };
    // what you can make out through the crack: a faint light in the room, on your screen only (made now so the light count never changes)
    this.crackLight = new THREE.PointLight(0x9fb4c8, 0, 9, 1.2); o.scene.add(this.crackLight);
    addEventListener('mousemove', (e) => { if (!this.cupIn || !document.pointerLockElement) return; const P = this.peek; P.yaw = THREE.MathUtils.clamp(P.yaw - e.movementX * 0.002, -0.45, 0.45); P.pitch = THREE.MathUtils.clamp(P.pitch - e.movementY * 0.002, -0.3, 0.25); });
    addEventListener('keydown', (e) => { if (this.active && !e.repeat && /^Digit[1-3]$/.test(e.code) && this.canAct) this.useItem(+e.code.slice(5) - 1); });
  }

  // ------------------------------------------------------------------ setup
  begin(match) {
    this.reset();
    this.active = true; this.match = match; this.stage = null; this.endsAt = 0;
    this.seekers = new Set(); this.caught = new Set(); this.inv = []; this.fx = {};
    this.items = new Map(); this.traps = new Map(); this.cups = new Map(); this.marks = [];
    this.spawned = false; this.alerted = new Map(); this.cupIn = null; this.under = null; this.cupT = 0; this.cupCd = 0; this.stuckT = 0; this.spec = null;
    document.body.classList.add('mphide');
    this.findFurniture();
    const S = this.o.story; S.have.laptop = false; S.mapBig = false; S.render?.();
    S.pointToNotepad = () => {};                    // no story tips in this mode (put back in reset)
    const C = this.o.chars();
    for (const n of [C.manju, C.mutty, C.zoya]) { n.reset?.(); n.state = 'off'; if (n.root) n.root.visible = false; }
    C.manju.enabled = true;
    this.hud.hidden = false; this.renderHud();
    const q = this.queue; this.queue = []; this.armed = false; q.forEach((f) => f());
  }
  reset() {
    if (!this.active && !this.hud) return;
    if (this.crackLight) this.crackLight.intensity = 0;
    this.active = false; document.body.classList.remove('mphide', 'hs-seeker', 'hs-blind', 'hs-cup', 'hs-spec');
    for (const it of this.items?.values() || []) this.o.scene.remove(it.obj);
    for (const t of this.traps?.values() || []) this.o.scene.remove(t.obj);
    this.items?.clear(); this.traps?.clear();
    this.hud.hidden = true; this.endEl.hidden = true; this.invEl.innerHTML = ''; this.markEl.innerHTML = '';
    if (this.o.story?.have) this.o.story.have.laptop = false;
    if (this.o.story && Object.hasOwn(this.o.story, 'pointToNotepad')) delete this.o.story.pointToNotepad;
    this.mp.peers.forced = null;
  }
  get me() { return this.net.id; }
  get role() { return this.seekers?.has(this.me) ? 'seeker' : this.caught?.has(this.me) ? 'caught' : 'hider'; }
  get isSeeker() { return this.role === 'seeker'; }
  get canAct() { return this.stage === 'seek' || (this.stage === 'hide' && !this.isSeeker); }
  // movement off: seekers counting, caught (spectating), in a cupboard / under a bed, stuck in a trap
  get frozen() { return this.active && (this.role === 'caught' || (this.isSeeker && this.stage === 'hide') || !!this.cupIn || !!this.under || this.stuckT > 0 || this.stage === 'end'); }
  get speedMul() { return this.fx?.speed > 0 ? 1.45 : 1; }
  clamp(pos) {
    if (!this.active) return;
    if (this.stage === 'pick' || (this.stage === 'hide' && this.isSeeker)) { pos.x = THREE.MathUtils.clamp(pos.x, ARENA.x0, ARENA.x1); pos.z = THREE.MathUtils.clamp(pos.z, ARENA.z0, ARENA.z1); }
  }

  // every bedroom's two steel almirahs (cupboards) and the mattresses (beds), found in the building mesh by colour
  findFurniture() {
    if (this.cupList) return;
    const find = (rgb) => { let hit = null; this.o.scene.traverse((o) => { if (hit || !o.isMesh || !/^static/.test(o.name) || !o.material?.color) return; const c = o.material.color.clone().convertLinearToSRGB(); if (Math.abs(c.r - rgb[0]) + Math.abs(c.g - rgb[1]) + Math.abs(c.b - rgb[2]) < 0.03) hit = o; }); return hit; };
    const boxes = (mesh) => mesh ? splitBoxes(mesh) : [];
    const alm = [...boxes(find([0.231, 0.302, 0.388])), ...boxes(find([0.110, 0.165, 0.157]))].filter((b) => b[4] - b[1] > 1.6);
    const beds = boxes(find([0.137, 0.427, 0.533])).filter((b) => b[3] - b[0] > 0.6 && b[5] - b[2] > 0.6);
    const col = this.o.getCollider?.(), rc = new THREE.Raycaster(); rc.firstHitOnly = true;
    const free = (from, dir) => { if (!col) return 9; rc.set(from, dir); rc.far = 3; const h = rc.intersectObject(col, false)[0]; return h ? h.distance : 9; };
    alm.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
    this.cupList = alm.map((b, i) => {
      const c = V((b[0] + b[3]) / 2, b[1] + 1.0, (b[2] + b[5]) / 2), dx = b[3] - b[0], dz = b[5] - b[2];
      // the front is across the shallow side, the way that isn't the wall
      const axes = dx < dz ? [V(1, 0, 0), V(-1, 0, 0)] : [V(0, 0, 1), V(0, 0, -1)], half = Math.min(dx, dz) / 2 + 0.02;
      const f = axes.map((a) => free(c.clone().addScaledVector(a, half), a)), dir = f[0] >= f[1] ? axes[0] : axes[1];
      return { id: `c${i}`, box: b, c, dir, floor: b[1], front: c.clone().addScaledVector(dir, half + 0.45).setY(b[1]) };
    });
    beds.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
    this.bedList = beds.map((b) => ({ box: b, c: V((b[0] + b[3]) / 2, b[1] - 0.36, (b[2] + b[5]) / 2), long: b[3] - b[0] > b[5] - b[2] ? 'x' : 'z' }));
  }

  // ------------------------------------------------------------------ server events
  onStage(m) {
    const prev = this.stage;
    this.stage = m.stage; this.endsAt = m.endsAt; this.seekers = new Set(m.seekers); this.caught = new Set(m.caught);
    const S = this.o.story, C = this.o.chars();
    if (m.stage === 'pick') { S.banner('HIDE AND SEEK', 'mutty picks the seeker', 'whoever he bites first is it.  you can\'t leave the courtyard.'); if (this.mp.isHost) this.startPick(); }
    if (m.stage === 'hide') {
      this.endPick();
      if (this.isSeeker) S.banner('YOU\'RE THE SEEKER', 'count to 30', 'they\'re hiding.  then find them.');
      else S.banner('HIDE', '30 seconds', m.seekerType === 'npc' || m.seekerType === 'infected' ? 'manju, mutty and zoya come looking after that.' : 'get out of the courtyard.  find somewhere.');
      if (this.mp.isHost && !this.spawned) { this.spawned = true; this.spawnItems(); }
    }
    if (m.stage === 'seek') {
      S.banner('READY OR NOT', this.isSeeker ? 'go find them' : 'here they come', '7 minutes.');
      if (this.mp.isHost && ['npc', 'both', 'infected'].includes(this.match.seekerType)) this.spawnNpcs();
      this.o.audio.stareSting?.();
    }
    if (m.stage === 'end') { for (const n of [C.manju, C.mutty, C.zoya]) { n.state = 'off'; if (n.root) n.root.visible = false; } this.leaveHiding(); }
    this.applyRole(); this.renderHud();
  }
  onPicked(m) {
    this.seekers.add(m.id);
    const nm = this.nameOf(m.id);
    this.o.story.toast(m.id === this.me ? 'mutty got you' : `mutty got ${nm}`, m.id === this.me ? 'you\'re the seeker' : `${nm} is the seeker`);
    this.o.audio.muttyBite?.(0);
    this.applyRole(); this.renderHud();
  }
  onCaught(m) {
    this.seekers = new Set(m.seekers); this.caught = new Set(m.caught);
    const who = m.id === this.me ? 'you' : this.nameOf(m.id), by = m.by === 'npc' ? 'the NPCs' : m.by === this.me ? 'you' : this.nameOf(m.by);
    if (m.id === this.me) {
      this.leaveHiding(); this.o.audio.scream?.();
      if (m.infected) this.o.story.banner('CAUGHT', 'you\'re infected', 'now you seek too.  catch the rest.');
      else { this.o.story.banner('CAUGHT', 'you\'re out', 'click to watch someone else.'); this.nextSpec(); }
    } else this.o.story.toast(`${who} got caught`, `by ${by}.  ${this.hidersLeft()} left.`);
    this.applyRole(); this.renderHud();
  }
  onCup(m) {
    if (m.who == null) this.cups.delete(m.id); else this.cups.set(m.id, m.who);
    if (m.denied) { this.pendingCup = null; this.o.story.toast('someone\'s in there', ''); return; }
    if (this.pendingCup === m.id && m.who === this.me) { this.pendingCup = null; this.enterCup(this.cupList.find((c) => c.id === m.id)); }
  }
  onEnd(m) {
    const won = m.winner === 'hiders' ? (m.survivors.includes(this.me)) : this.seekers.has(this.me) || m.seekers.includes(this.me);
    const rows = (this.match.roster || []).map((r) => {
      const st = m.survivors.includes(r.id) ? 'hid till the end' : m.seekers.includes(r.id) ? 'seeker' : 'caught';
      const n = m.catches.filter((c) => c.by === r.id).length;
      return `<li><span class="nm">${esc(r.name)}${r.id === this.me ? ' (you)' : ''}</span><span>${st}${n ? ` · caught ${n}` : ''}</span></li>`;
    }).join('');
    this.endEl.innerHTML = `<div class="box"><h2>${m.winner === 'hiders' ? 'THE HIDERS WIN' : 'THE SEEKERS WIN'}</h2><p class="${won ? 'w' : 'l'}">${won ? 'you won.' : 'you lost.'}</p><ul>${rows}</ul><p class="dim">back to the lobby in a moment</p></div>`;
    this.endEl.hidden = false;
  }
  onHostChange() {
    if (!this.mp.isHost || this.stage !== 'seek') return;
    // the new host takes over the NPCs where they were
    const C = this.o.chars();
    for (const [k, n] of Object.entries({ manju: C.manju, mutty: C.mutty, zoya: C.zoya })) {
      const st = this.npcState?.find((e) => e.k === k);
      if (st?.v && n.nav?.ready) n.place(V(...st.p));
    }
  }

  // ------------------------------------------------------------------ roles, HUD
  applyRole() {
    document.body.classList.toggle('hs-seeker', this.isSeeker);
    document.body.classList.toggle('hs-blind', this.isSeeker && this.stage === 'hide');
    document.body.classList.toggle('hs-spec', this.role === 'caught');
    for (const p of this.mp.peers.list.values()) p.tag.classList.toggle('seeker', this.seekers.has(p.id));
  }
  hidersLeft() { return (this.match.roster || []).filter((r) => this.net.room?.players.some((p) => p.id === r.id) && !this.seekers.has(r.id) && !this.caught.has(r.id)).length; }
  nameOf(id) { return this.match.roster?.find((r) => r.id === id)?.name || this.mp.peers.get(id)?.name || 'someone'; }
  renderHud() {
    if (!this.active) return;
    const st = { pick: 'MUTTY PICKS', hide: 'HIDE', seek: 'SEEK', end: 'OVER' }[this.stage] || '';
    const role = this.role === 'seeker' ? '<b class="r s">SEEKER</b>' : this.role === 'caught' ? '<b class="r c">CAUGHT · spectating</b>' : '<b class="r h">HIDER</b>';
    this.hud.querySelector('.st').textContent = st;
    this.hud.querySelector('.role').innerHTML = `${role}<span class="left">${this.hidersLeft()} hiding</span>`;
    this.invEl.innerHTML = [0, 1, 2].map((i) => { const k = this.inv[i]; return `<div class="s ${k ? '' : 'e'}" style="--c:${k ? COL[k] : '#333'}"><span class="n">${i + 1}</span>${k ? `<img src="${iconURL(k)}"><span class="nm">${KINDS[k].name}</span>` : ''}</div>`; }).join('');
  }
  ui() {
    const el = (id, html, parent = document.body) => { const e = document.createElement('div'); e.id = id; e.innerHTML = html; e.hidden = true; parent.appendChild(e); return e; };
    this.hud = el('hshud', '<div class="st"></div><div class="tm">0:00</div><div class="role"></div>');
    this.invEl = el('hsinv', ''); this.invEl.hidden = false;
    this.endEl = el('hsend', '');
    this.markEl = el('hsmarks', ''); this.markEl.hidden = false;
    el('hsblind', '<div><h2>COUNT TO 30</h2><p>they\'re hiding.</p><b class="cd"></b></div>').hidden = false;
    el('hscup', '<i class="dl"></i><i class="dr"></i><span>in the almirah · E to get out</span>').hidden = false;
    el('hsspec', '<span class="who"></span><small>click for the next player</small>').hidden = false;
  }

  // ------------------------------------------------------------------ per frame
  // ctx: { feet, dt }; may move the camera (cupboard, under a bed, spectating)
  update(dt, ctx) {
    if (!this.active) return;
    const left = Math.max(0, (this.endsAt - this.net.serverNow()) / 1000);
    this.hud.querySelector('.tm').textContent = fmt(left);
    this.hud.classList.toggle('low', this.stage === 'seek' && left < 60);
    const cd = document.querySelector('#hsblind .cd'); if (cd) cd.textContent = Math.ceil(left);
    for (const k of Object.keys(this.fx)) this.fx[k] = Math.max(0, this.fx[k] - dt);
    this.cupCd = Math.max(0, this.cupCd - dt); this.stuckT = Math.max(0, this.stuckT - dt);
    this.mp.peers.forced = this.fx.reveal > 0 ? new Set([...this.mp.peers.list.keys()].filter((id) => !this.seekers.has(id) && !this.caught.has(id))) : null;
    document.body.classList.toggle('hs-invis', this.fx.invis > 0);
    // items: walk over them
    if (this.canAct && this.role !== 'caught') {
      for (const it of this.items.values()) {
        it.obj.position.y = it.y + 0.55 + Math.sin(performance.now() / 400 + it.ph) * 0.06; it.obj.material.rotation = 0;
        if (it.asked || it.obj.position.distanceTo(V(ctx.feet.x, it.y + 0.55, ctx.feet.z)) > 1.0 || Math.abs(ctx.feet.y - it.y) > 1.2) continue;
        const w = KINDS[it.kind].who; if ((w === 'hider' && this.isSeeker) || (w === 'seeker' && !this.isSeeker) || this.inv.length >= 3) continue;
        it.asked = true; this.net.send({ t: 'claim', item: it.id });
      }
    }
    // traps: step on someone else's and you're stuck
    for (const t of this.traps.values()) {
      if (t.owner === this.me || this.role === 'caught' || this.stuckT > 0) continue;
      if (Math.hypot(t.p.x - ctx.feet.x, t.p.z - ctx.feet.z) < 0.5 && Math.abs(t.p.y - ctx.feet.y) < 0.6) { this.net.send({ t: 'ev', k: 'snap', id: t.id }); this.snap(t.id, true); }
    }
    // cupboard: the seekers hear about you after a while
    if (this.cupIn) {
      this.cupT += dt;
      if (this.cupT >= this.nextAlert) { this.nextAlert += CUP_REALERT; this.net.send({ t: 'ev', k: 'cupalert', p: this.cupIn.front.toArray(), id: this.cupIn.id }); this.o.story.toast('they know where you are', 'you\'ve been in there too long'); }
    }
    this.updateMarks(dt);
    if (this.mp.isHost && this.stage === 'pick') this.updatePick(dt);
    if (!this.mp.isHost) this.applyNpcs(dt);
    else this.sendNpcs();
    this.camera(ctx);
  }
  // the camera, where the player isn't simply standing
  camera() {
    const cam = this.o.camera;
    if (!this.cupIn) this.crackLight.intensity = 0;
    if (this.cupIn) {        // your eye at the crack between the two doors; the mouse peeks a little left / right / up / down
      const c = this.cupIn, side = V(-c.dir.z, 0, c.dir.x);
      cam.position.copy(c.front).addScaledVector(c.dir, -0.43).setY(c.floor + 1.5);
      const look = c.dir.clone().applyAxisAngle(V(0, 1, 0), this.peek.yaw); look.y = Math.tan(this.peek.pitch);
      cam.lookAt(cam.position.clone().add(look));
      this.crackLight.position.copy(c.front).addScaledVector(c.dir, 1.6).setY(c.floor + 1.7); this.crackLight.intensity = 2.2;
      document.getElementById('hscup').style.setProperty('--px', `${(-this.peek.yaw / 0.45 * 18).toFixed(1)}vw`);
      return;
    }
    if (this.under) { const b = this.under; cam.position.copy(b.c).setY(b.c.y + 0.2); cam.lookAt(cam.position.clone().add(b.out)); return; }
    if (this.role === 'caught') {
      const p = this.mp.peers.get(this.spec);
      if (!p || this.caught.has(p.id)) { if (!this._specT || performance.now() - this._specT > 1000) { this._specT = performance.now(); this.nextSpec(); } }
      if (p) {
        const f = V(Math.sin(p.yaw), 0, Math.cos(p.yaw)), head = p.head();
        const want = head.clone().addScaledVector(f, -2.4).setY(head.y + 0.5);
        const col = this.o.getCollider?.();
        if (col) { const rc = this._src ||= new THREE.Raycaster(); rc.firstHitOnly = true; const d = want.clone().sub(head); const L = d.length(); rc.set(head, d.normalize()); rc.far = L; const h = rc.intersectObject(col, false)[0]; if (h) want.copy(head).addScaledVector(d, Math.max(0.3, h.distance - 0.25)); }
        // main.js puts the camera back on your own body every frame, so the follow camera keeps its own position
        if (!this.specPos || this.specFor !== p.id || this.specPos.distanceTo(want) > 12) { this.specPos = want.clone(); this.specFor = p.id; }
        else this.specPos.lerp(want, 0.2);
        cam.position.copy(this.specPos); cam.lookAt(head);
      }
      const w = document.querySelector('#hsspec .who'); if (w) w.textContent = p ? `watching ${p.name}${this.seekers.has(p.id) ? ' (seeker)' : ''}` : 'nobody to watch';
    }
  }
  // what everyone else sees of you
  decorate(local) {
    if (!this.active) return;
    if (this.role === 'caught' && !this.match.seekerType?.includes('infected')) { local.gone = 1; local.notag = 1; }
    if (this.cupIn) { local.gone = 1; local.notag = 1; local.hid = 1; local.cup = this.cupIn.id; }
    if (this.under) { const b = this.under; local.p = [b.c.x, b.c.y + 0.02, b.c.z].map((v) => Math.round(v * 100) / 100); local.yaw = b.yaw; local.act = 'under'; local.hid = 1; local.sp = 0; }
    if (this.fx.invis > 0) { local.gone = 1; local.notag = 1; local.hid = 1; }
    if (this.isSeeker) local.seek = 1;
  }

  // ------------------------------------------------------------------ input
  click() {
    if (!this.active) return false;
    if (this.role === 'caught') { this.nextSpec(); return true; }
    if (!this.isSeeker || this.stage !== 'seek') return false;
    // tag the hider in front of you, within reach
    const cam = this.o.camera, dir = V(); cam.getWorldDirection(dir);
    let best = null, bd = REACH;
    for (const p of this.mp.peers.list.values()) {
      if (!p.root.visible || this.seekers.has(p.id) || this.caught.has(p.id)) continue;
      const to = p.root.position.clone().setY(p.root.position.y + 1.0).sub(cam.position), d = to.length();
      if (d > bd + 0.6) continue;
      const flat = Math.hypot(p.root.position.x - cam.position.x, p.root.position.z - cam.position.z);
      if (flat > bd || to.normalize().dot(dir) < 0.55) continue;
      best = p; bd = flat;
    }
    this.o.audio.noiseHit && this.o.audio.ctx && this.o.audio.noiseHit(this.o.audio.out(0, 0), 900, 0.8, 0.08, 0.25);
    if (best) this.net.send({ t: 'catch', target: best.id });
    return true;
  }
  interact() {
    if (!this.active || this.stage === 'pick' || this.stage === 'end' || this.role === 'caught') return false;
    if (this.cupIn) { this.exitCup(); return true; }
    if (this.under) { this.exitUnder(); return true; }
    const { cup, bed } = this.target();
    if (bed) {
      const b = bed, feet = this.o.feet(), out = b.long === 'x' ? V(0, 0, Math.sign(feet.z - b.c.z) || 1) : V(Math.sign(feet.x - b.c.x) || 1, 0, 0);
      this.under = { ...b, out, yaw: b.long === 'x' ? Math.PI / 2 : 0 };
      this.o.audio.footstep?.(false); this.o.story.toast('under the bed', 'the NPCs can\'t see you here.  players can.  E to get out');
      return true;
    }
    if (cup) {
      if (this.isSeeker) {
        this.creak(cup.front, true);
        const who = this.cups.get(cup.id);
        if (who != null && this.stage === 'seek') this.net.send({ t: 'catch', target: who }); else this.o.story.toast('empty', '');
        return true;
      }
      if (this.cupCd > 0) { this.o.story.toast('wait', `you can get in again in ${Math.ceil(this.cupCd)} s`); return true; }
      this.pendingCup = cup.id; this.net.send({ t: 'cup', id: cup.id, in: true });
      return true;
    }
    return false;
  }
  // the E prompt under the crosshair (main.js shows it in place of the story's hints in this mode)
  hint() {
    if (!this.active || this.stage === 'pick' || this.stage === 'end' || this.role === 'caught') return null;
    if (this.cupIn) return '<span class="key">E</span>get out';
    if (this.under) return '<span class="key">E</span>crawl out';
    const now = performance.now();
    if (now - (this._hintT || 0) > 150) { this._hintT = now; this._hint = this.target(); }
    const { cup, bed } = this._hint;
    if (bed) return '<span class="key">E</span>hide under the bed';
    if (cup) return this.isSeeker ? '<span class="key">E</span>open the almirah' : this.cupCd > 0 ? `almirah  · ${Math.ceil(this.cupCd)} s` : '<span class="key">E</span>hide in the almirah';
    return null;
  }
  // what E would use: whatever you're looking at more directly, an almirah in front of you or (hiders) a bed beside you
  target() {
    const feet = this.o.feet(), cam = this.o.camera, dir = V(); cam.getWorldDirection(dir);
    let cup = null, cupScore = 0.3, cd = 1.4;
    for (const c of this.cupList) {
      if (Math.abs(c.floor - feet.y) > 1.0) continue;
      const d = Math.hypot(c.front.x - feet.x, c.front.z - feet.z); if (d > cd) continue;
      const k = c.c.clone().sub(cam.position).normalize().dot(dir); if (k < 0.3) continue;
      cup = c; cd = d; cupScore = k;
    }
    let bed = null, bedScore = 0.2;
    if (!this.isSeeker) {
      for (const b of this.bedList) {
        const [x0, , z0, x1, y1, z1] = b.box;
        if (Math.abs(b.c.y - feet.y) > 0.8) continue;
        const dx = Math.max(x0 - feet.x, 0, feet.x - x1), dz = Math.max(z0 - feet.z, 0, feet.z - z1);
        if (Math.hypot(dx, dz) > 0.75) continue;
        const k = V((x0 + x1) / 2, y1, (z0 + z1) / 2).sub(cam.position).normalize().dot(dir);
        if (k > bedScore) { bed = b; bedScore = k; }
      }
    }
    return bed && (!cup || bedScore > cupScore) ? { bed } : { cup };
  }

  // ------------------------------------------------------------------ cupboards, beds
  enterCup(c) {
    if (!c) return;
    this.cupIn = c; this.cupT = 0; this.nextAlert = CUP_ALERT; this.peek.yaw = 0; this.peek.pitch = 0;
    document.body.classList.add('hs-cup'); this.creak(c.front, true);
    this.net.send({ t: 'ev', k: 'creak', p: c.front.toArray() });
    this.o.setTorch?.(false);
  }
  exitCup() {
    const c = this.cupIn; if (!c) return;
    this.cupIn = null; this.cupCd = CUP_CD; document.body.classList.remove('hs-cup');
    this.net.send({ t: 'cup', id: c.id, in: false }); this.creak(c.front, true);
    this.net.send({ t: 'ev', k: 'creak', p: c.front.toArray() });
  }
  exitUnder() { this.under = null; }
  leaveHiding() { if (this.cupIn) this.exitCup(); this.under = null; this.pendingCup = null; }
  creak(p, loud) {
    const A = this.o.audio; if (!A.ctx) return;
    const d = this.o.camera.position.distanceTo(p), far = Math.min(1, d / 30); if (far >= 1) return;
    const o = A.out(this.pan(p), far * 0.8);
    A.noiseHit(o, 380, 6, 0.5, loud ? 0.5 : 0.25, 'bandpass'); A.noiseHit(o, 1200, 10, 0.25, 0.25, 'bandpass', 0.18); A.noiseHit(o, 160, 1, 0.12, 0.6, 'lowpass', 0.42);
  }
  pan(p) { const f = V(); this.o.camera.getWorldDirection(f); const r = V(-f.z, 0, f.x).normalize(); return Math.max(-1, Math.min(1, p.clone().sub(this.o.camera.position).setY(0).normalize().dot(r))); }

  // ------------------------------------------------------------------ items
  spawnItems() {
    const nav = this.o.nav(); if (!nav?.ready) return;
    const R = rng(this.match.seed), n = Math.min(60, 12 + (this.match.roster?.length || 1) * 3), list = [];
    const kinds = Object.keys(KINDS), wsum = kinds.reduce((a, k) => a + KINDS[k].w, 0);
    for (let t = 0; t < 4000 && list.length < n; t++) {
      const i = Math.floor(R() * nav.x.length); if (!nav.reach[i]) continue;
      const x = nav.x[i], y = nav.y[i], z = nav.z[i];
      if (x > ARENA.x0 - 2 && x < ARENA.x1 + 2 && z > ARENA.z0 - 3 && z < ARENA.z1 + 3 && y < 2) continue;       // not in the courtyard
      if (list.some((it) => Math.hypot(it.x - x, it.z - z) < 6 && Math.abs(it.y - y) < 1)) continue;
      let r = R() * wsum, kind = kinds[0]; for (const k of kinds) { r -= KINDS[k].w; if (r <= 0) { kind = k; break; } }
      list.push({ id: `i${list.length}`, kind, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2) });
    }
    this.net.send({ t: 'items', list }); this.setItems(list);
  }
  setItems(list) {
    for (const it of this.items.values()) this.o.scene.remove(it.obj); this.items.clear();
    for (const it of list) {
      if (it.by != null) continue;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex(it.kind), transparent: true, depthWrite: false, fog: false }));
      sp.scale.setScalar(0.42); sp.position.set(it.x, it.y + 0.55, it.z); sp.userData.noRetro = true; this.o.scene.add(sp);
      this.items.set(it.id, { ...it, obj: sp, ph: Math.random() * 6 });
    }
  }
  onClaimed(m) {
    const it = this.items.get(m.item); if (!it) return;
    this.o.scene.remove(it.obj); this.items.delete(m.item);
    if (m.id === this.me) { this.inv.push(it.kind); this.o.audio.tick?.(); this.o.story.toast(KINDS[it.kind].name, `press ${this.inv.length} to use`); this.renderHud(); }
  }
  useItem(i) {
    const k = this.inv[i]; if (!k || this.role === 'caught' || this.cupIn) return;
    this.inv.splice(i, 1); const feet = this.o.feet(), S = this.o.story;
    if (k === 'speed') { this.fx.speed = KINDS.speed.secs; S.toast('speed boost', '6 seconds'); }
    if (k === 'invis') { this.fx.invis = KINDS.invis.secs; S.toast('invisible', '5 seconds.  nobody can see you.'); }
    if (k === 'reveal') { this.fx.reveal = KINDS.reveal.secs; S.toast('highlight', 'everyone hiding, for 6 seconds'); }
    if (k === 'map') { S.have.laptop = true; S.render?.(); S.toast('the map', 'bottom left.  M for the big one.'); }
    if (k === 'trap') { const id = `t${this.me}_${Date.now() % 1e6}`; const p = [feet.x, feet.y, feet.z].map((v) => +v.toFixed(2)); this.net.send({ t: 'ev', k: 'trap', id, p }); this.addTrap(id, p, this.me); S.toast('trap set', 'anyone else who steps on it gets stuck'); }
    this.renderHud();
  }
  addTrap(id, p, owner) {
    const g = new THREE.Group(), m = new THREE.MeshLambertMaterial({ color: 0x5a5c60 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 4, 12), m); ring.rotation.x = Math.PI / 2; g.add(ring);
    for (let i = 0; i < 10; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.07, 3), m); const a = i / 10 * Math.PI * 2; t.position.set(Math.cos(a) * 0.2, 0.035, Math.sin(a) * 0.2); g.add(t); }
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.01, 8), new THREE.MeshLambertMaterial({ color: 0x8a6a3a })); plate.position.y = 0.01; g.add(plate);
    g.position.set(p[0], p[1] + 0.02, p[2]); this.o.retro?.apply?.(g); this.o.scene.add(g);
    this.traps.set(id, { id, p: V(...p), owner, obj: g });
  }
  snap(id, me) {
    const t = this.traps.get(id); if (!t) return;
    this.o.scene.remove(t.obj); this.traps.delete(id);
    const A = this.o.audio; if (A.ctx) { const far = Math.min(1, this.o.camera.position.distanceTo(t.p) / 25); if (far < 1) { const o = A.out(this.pan(t.p), far); A.noiseHit(o, 2400, 2, 0.08, 0.9); A.noiseHit(o, 400, 1, 0.2, 0.6, 'lowpass', 0.01); } }
    if (me) { this.stuckT = 3; this.o.story.toast('bear trap', 'stuck for 3 seconds'); this.o.burst?.(250); }
  }
  // ------------------------------------------------------------------ relayed events
  onEv(m) {
    if (m.k === 'trap') this.addTrap(m.id, m.p, m.id.split('_')[0].slice(1) * 1);
    if (m.k === 'snap') this.snap(m.id, false);
    if (m.k === 'creak') this.creak(V(...m.p), true);
    if (m.k === 'cupalert') {
      if (this.isSeeker) { this.addMark(V(...m.p), 8); this.o.story.toast('someone\'s in an almirah', 'the marker shows where'); }
      if (this.mp.isHost) { this.alerted.set(m.id, V(...m.p)); this.o.chars().manju.summon?.(V(...m.p)); }
    }
    if (m.k === 'creak' && this.mp.isHost) { const C = this.o.chars(); if (C.manju.state === 'roam' || C.manju.state === 'idle') C.manju.summon?.(V(...m.p)); }
  }
  addMark(p, secs) { const e = document.createElement('div'); e.className = 'mk'; e.textContent = '!'; this.markEl.appendChild(e); this.marks.push({ p, t: secs, e }); }
  updateMarks(dt) {
    const W = innerWidth, H = innerHeight, v = V();
    for (const mk of [...this.marks]) {
      mk.t -= dt; if (mk.t <= 0) { mk.e.remove(); this.marks.splice(this.marks.indexOf(mk), 1); continue; }
      v.copy(mk.p).setY(mk.p.y + 1.2).project(this.o.camera);
      const behind = v.z > 1; let x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
      if (behind) { x = W - x; y = H - 40; }
      mk.e.style.transform = `translate(${Math.min(W - 20, Math.max(20, x)).toFixed(0)}px, ${Math.min(H - 20, Math.max(20, y)).toFixed(0)}px) translate(-50%, -50%)`;
      mk.e.textContent = `! ${Math.round(this.o.camera.position.distanceTo(mk.p))} m`;
    }
  }
  nextSpec() {
    // anyone still in the game (hiders in an almirah / under a bed / invisible too, and the seekers), not other spectators
    const ids = [...this.mp.peers.list.values()].filter((p) => p.buf.length && !this.caught.has(p.id)).map((p) => p.id);
    if (!ids.length) { this.spec = null; return; }
    const i = ids.indexOf(this.spec); this.spec = ids[(i + 1) % ids.length];
  }

  // ------------------------------------------------------------------ the courtyard pick (host runs Mutty)
  startPick() {
    const m = this.o.chars().mutty; if (!m.ready) return;
    m.state = 'mp'; m.root.visible = true; m.root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) o.visible = true; });
    this.pk = { pos: V(YARD.x + 9, 0, YARD.z), yaw: -Math.PI / 2, target: null, retarget: 0, pause: 0, speed: 3.6, bitten: new Set() };
    this.pk.pos.y = this.groundAt(this.pk.pos.x, this.pk.pos.z);
    m.play('Crawl', 0.2);
  }
  endPick() { if (!this.pk) return; const m = this.o.chars().mutty; m.state = 'off'; if (m.root) m.root.visible = false; this.pk = null; }
  updatePick(dt) {
    const pk = this.pk, m = this.o.chars().mutty; if (!pk || !m.root) return;
    const people = [{ id: this.me, p: this.o.feet() }, ...[...this.mp.peers.list.values()].filter((p) => p.root.visible).map((p) => ({ id: p.id, p: p.root.position }))].filter((x) => !this.seekers.has(x.id));
    pk.speed = Math.min(6.2, pk.speed + dt * 0.08);
    if (pk.pause > 0) { pk.pause -= dt; if (pk.pause <= 0) m.play('Crawl', 0.2); }
    else {
      pk.retarget -= dt;
      if (!pk.target || pk.retarget <= 0 || !people.some((x) => x.id === pk.target)) { const c = people[Math.floor(Math.random() * people.length)]; pk.target = c?.id; pk.retarget = 3 + Math.random() * 2; }
      const t = people.find((x) => x.id === pk.target);
      if (t) {
        const dx = t.p.x - pk.pos.x, dz = t.p.z - pk.pos.z, d = Math.hypot(dx, dz);
        let dy = Math.atan2(dx, dz) - pk.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
        pk.yaw += dy * Math.min(1, dt * 5);
        const sp = pk.speed * Math.max(0.2, Math.cos(dy));
        pk.pos.x += Math.sin(pk.yaw) * sp * dt; pk.pos.z += Math.cos(pk.yaw) * sp * dt;
        pk.pos.x = THREE.MathUtils.clamp(pk.pos.x, ARENA.x0, ARENA.x1); pk.pos.z = THREE.MathUtils.clamp(pk.pos.z, ARENA.z0, ARENA.z1);
        if (m.actions?.Crawl) m.actions.Crawl.timeScale = Math.min(2.4, sp / 1.2);
        if (d < 0.95) { this.net.send({ t: 'seeker', id: t.id }); pk.pause = 1.6; pk.target = null; m.play('Attack', 0.1, true); this.o.audio.muttyBite?.(0); }
        if (d < 8 && Math.random() < dt * 0.5) this.o.audio.muttyScuttle?.(0, Math.min(1, d / 16), 0.3);
      }
    }
    m.pos.copy(pk.pos); m.yaw = pk.yaw; m.root.position.copy(pk.pos); m.root.rotation.y = pk.yaw;
    m.mixer?.update(dt);
  }
  groundAt(x, z) {
    const col = this.o.getCollider?.(); if (!col) return 0;
    const rc = this._grc ||= new THREE.Raycaster(); rc.firstHitOnly = true; rc.set(V(x, 3, z), V(0, -1, 0)); rc.far = 6;
    const h = rc.intersectObject(col, false)[0]; return h ? h.point.y : 0;
  }

  // ------------------------------------------------------------------ NPC seekers (the host runs them)
  spawnNpcs() {
    const C = this.o.chars(), anyone = this.o.feet();
    C.manju.enabled = true;
    for (const n of [C.manju, C.mutty, C.zoya]) if (n.ready && n.nav?.ready) n.spawnFar(anyone);
  }
  // every frame on the host during the match: each NPC hunts the hider nearest to it, using the same senses as in the
  // story (lc: the host's own { feet, eyePos, camDir, torchOn, torchI, noise, crouch })
  npcs(dt, lc) {
    if (!this.active || !this.mp.isHost) return;
    const C = this.o.chars();
    if (this.stage !== 'seek' || !['npc', 'both', 'infected'].includes(this.match.seekerType)) return;
    const targets = [];
    if (this.role === 'hider') targets.push({ id: this.me, ctx: { ...lc, hidden: !!(this.cupIn || this.under || this.fx.invis > 0), safe: false, inRoom: false, lit: 0 } });
    for (const p of this.mp.peers.list.values()) {
      if (this.seekers.has(p.id) || this.caught.has(p.id)) continue;
      const m = p.buf[p.buf.length - 1]?.m; if (!m) continue;
      const feet = V(...m.p), eye = feet.clone().setY(feet.y + (m.cr ? 1.1 : 1.6));
      const camDir = V(Math.sin(m.yaw) * Math.cos(m.pi || 0), -Math.sin(m.pi || 0), Math.cos(m.yaw) * Math.cos(m.pi || 0));
      targets.push({ id: p.id, ctx: { feet, eyePos: eye, camDir, torchOn: !!m.tr, torchI: m.tr ? 6 : 0, noise: m.sp > 4.5 ? 12 : m.sp > 0.5 && !m.cr ? 4 : 0, crouch: !!m.cr, hidden: !!m.hid, safe: false, inRoom: false, lit: 0 } });
    }
    if (!targets.length) return;
    for (const n of [C.manju, C.mutty, C.zoya]) {
      if (!n.ready || n.state === 'off' && n !== C.manju) continue;
      const np = n.pos || n.root?.position; if (!np) continue;
      let best = targets[0], bd = Infinity;
      for (const t of targets) { const d = np.distanceTo(t.ctx.feet) + Math.abs(np.y - t.ctx.feet.y) * 4; if (d < bd) { bd = d; best = t; } }
      this.curTarget = best.id;
      n.update(dt, best.ctx);
    }
    this.curTarget = null;
    // an almirah that gave itself away: whichever NPC gets to its door first pulls it open
    for (const [id, p] of this.alerted) {
      const who = this.cups.get(id); if (who == null) { this.alerted.delete(id); continue; }
      for (const n of [C.manju, C.mutty, C.zoya]) {
        const np = n.pos; if (!np || n.state === 'off' || !n.root?.visible) continue;
        if (Math.hypot(np.x - p.x, np.z - p.z) < 1.3 && Math.abs(np.y - p.y) < 1.2) { this.alerted.delete(id); this.net.send({ t: 'catch', target: who, by: 'npc' }); this.net.send({ t: 'ev', k: 'creak', p: p.toArray() }); this.creak(p, true); break; }
      }
    }
  }
  // an NPC caught or bit whoever it was after (main.js sends Manju's catch and Mutty's bite here)
  npcCaught(by) {
    if (!this.active) return true;
    if (this.mp.isHost && this.curTarget != null && this.stage === 'seek') this.net.send({ t: 'catch', target: this.curTarget, by: 'npc' });
    const C = this.o.chars();
    if (by === 'manju') setTimeout(() => { if (this.active && C.manju.state === 'catch') C.manju.setState('roam'); }, 1200);
    return true;
  }
  sendNpcs() {
    if (!(this.stage === 'pick' || this.stage === 'seek')) return;
    const now = performance.now(); if (now - (this._npcT || 0) < 150) return;      // ~7 a second, only when they moved (see below)
    const C = this.o.chars(), l = [];
    for (const [k, n] of Object.entries({ manju: C.manju, mutty: C.mutty, zoya: C.zoya })) {
      if (!n.root) continue;
      const v = n.state !== 'off' && !!n.ready;
      l.push({ k, v, p: [n.root.position.x, n.root.position.y, n.root.position.z].map((x) => Math.round(x * 100) / 100), y: Math.round(n.root.rotation.y * 100) / 100, c: clipOf(n) });
    }
    const key = JSON.stringify(l); if (key === this._npcKey && now - this._npcT < 1000) return;
    this._npcT = now; this._npcKey = key; this.net.send({ t: 'npc', l });
  }
  applyNpcs(dt) {
    const C = this.o.chars();
    for (const e of this.npcState || []) {
      const n = C[e.k]; if (!n?.root) continue;
      n.state = e.v ? 'mp' : 'off';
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

function clipOf(n) { return n.actions ? Object.keys(n.actions).find((k) => n.actions[k] === n.cur) || '' : ''; }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
const iconCache = {};
function iconCanvas(kind) {
  if (iconCache[kind]) return iconCache[kind];
  const S = 5, c = document.createElement('canvas'); c.width = c.height = 12 * S + 8; const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = COL[kind]; g.lineWidth = 3; g.strokeRect(1.5, 1.5, c.width - 3, c.height - 3);
  ART[kind].forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') { g.fillStyle = COL[kind]; g.fillRect(4 + x * S, 4 + y * S, S, S); } }));
  return (iconCache[kind] = c);
}
function iconURL(kind) { const c = iconCanvas(kind); return c._url ||= c.toDataURL(); }
const texCache = {};
function iconTex(kind) { if (texCache[kind]) return texCache[kind]; const t = new THREE.CanvasTexture(iconCanvas(kind)); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return (texCache[kind] = t); }
// split a merged mesh of boxes into each box's world-space bounds [x0, y0, z0, x1, y1, z1]
function splitBoxes(mesh) {
  const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index, N = pos.count; mesh.updateMatrixWorld();
  const parent = new Int32Array(N).map((_, i) => i), key = new Map();
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  for (let i = 0; i < N; i++) { const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`; if (key.has(k)) uni(i, key.get(k)); else key.set(k, i); }
  if (idx) for (let t = 0; t < idx.count; t += 3) { uni(idx.getX(t), idx.getX(t + 1)); uni(idx.getX(t), idx.getX(t + 2)); }
  else for (let t = 0; t < N; t += 3) { uni(t, t + 1); uni(t, t + 2); }
  const comp = new Map(), v = V();
  for (let i = 0; i < N; i++) {
    const r = find(i); v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    let b = comp.get(r); if (!b) comp.set(r, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
    b[0] = Math.min(b[0], v.x); b[1] = Math.min(b[1], v.y); b[2] = Math.min(b[2], v.z); b[3] = Math.max(b[3], v.x); b[4] = Math.max(b[4], v.y); b[5] = Math.max(b[5], v.z);
  }
  return [...comp.values()];
}
