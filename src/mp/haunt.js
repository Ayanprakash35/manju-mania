// What a player's game does when the game master sends something (server/room.js or, in single player,
// server/solo.js via src/mp/solo.js → gm {k, ...}). The game master's
// page is tools/gm.html; it needs the server's admin key, and nothing in the game opens it or sends these.
//   scare {n}          one of the director's scares: figure, follower, whisper, knock, doorCreak, doorSlam, lightDies,
//                      blackout, heartbeatFigure
//   torch {secs}       your torch dies for a while
//   lights {secs}      every corridor light goes out for a while
//   manju              Manju walks to where you are (hide and seek: the host's Manju, since the host runs him)
//   sound {n}          scream, heartbeat, steps (someone right behind you), mutty, zoya, cowshit
//   say {text, who}    a line in the dialogue box
//   banner {text, sub} a fake objective
//   kick               you've been dropped from the room
const SCARES = new Set(['figure', 'follower', 'whisper', 'knock', 'doorCreak', 'doorSlam', 'lightDies', 'blackout', 'heartbeatFigure']);

export class Haunt {
  // o: { mp, story, director, audio, voices, listener(), feet(), chars() → { manju }, setLights(mode) → previous, playing() }
  constructor(o) {
    this.o = o; this.t = 0; this.ran = false; this.lightsT = null; this.lightsPrev = null;
    // the director's scares only move (a figure fading, steps following you) while it updates, which it doesn't in
    // room 15, during hide and seek, or with an NPC close; for a while after a scare this keeps them going
    const D = o.director, upd = D.update.bind(D);
    D.update = (...a) => { this.ran = true; return upd(...a); };
    o.mp.net.on('gm', (m) => this.on(m));
    o.mp.net.on('to', (m) => { if (m.k === 'gmManju' && o.mp.isHost) this.manjuTo(m.p); });
  }
  on(m) {
    const o = this.o;
    if (m.k === 'kick') { o.story.toast('you were removed from the room', ''); return; }
    if (!o.playing()) return;
    if (m.k === 'scare' && SCARES.has(m.n)) { if (o.director.force(m.n)) this.t = 12; }
    if (m.k === 'torch') { o.director.torchOut = Math.max(o.director.torchOut, m.secs || 10); this.t = Math.max(this.t, m.secs || 10); }
    if (m.k === 'lights') {
      if (this.lightsPrev == null) this.lightsPrev = o.setLights('off');
      clearTimeout(this.lightsT);
      this.lightsT = setTimeout(() => { o.setLights(this.lightsPrev); this.lightsPrev = null; }, (m.secs || 20) * 1000);
      o.audio.pop?.();
    }
    if (m.k === 'manju') {
      const f = o.feet();
      if (o.mp.match?.mode === 'hide' && !o.mp.isHost) o.mp.net.send({ t: 'to', to: o.mp.match.hostId, k: 'gmManju', p: [f.x, f.y, f.z] });
      else this.manjuTo([f.x, f.y, f.z]);
    }
    if (m.k === 'sound') this.sound(m.n);
    if (m.k === 'say' && m.text) o.story.dialog(m.text, (m.who || '???').toUpperCase(), { blip: 90, speed: 26, hold: 4200 });
    if (m.k === 'banner' && m.text) o.story.banner('NEW OBJECTIVE', m.text, m.sub || '');
  }
  manjuTo(p) {
    const M = this.o.chars().manju; if (!M?.pos) return;
    const v = M.pos.clone().set(p[0], p[1], p[2]);
    if (M.state === 'off' && M.spawnFar) M.spawnFar(v);
    M.summon?.(v);
  }
  sound(n) {
    const { audio: A, voices: V, listener, feet } = this.o;
    const near = () => { const f = feet(); return { getPos: () => f.clone().setY(f.y + 1.5).addScaledVector(listener().dir, -2) }; };   // right behind you
    if (n === 'scream') A.scream?.();
    if (n === 'heartbeat') A.heartbeat?.(8, 1.3);
    if (n === 'steps') { const pan = Math.random() < 0.5 ? -0.3 : 0.3; for (let i = 0; i < 5; i++) setTimeout(() => A.stepAt(pan, 0.15, 0.45), i * 420); }
    const L = { listener: listener(), gain: 1.4, ref: 4 };
    if (n === 'mutty') V.play(V.pick('mutty', ['mutty_1', 'mutty_3', 'mutty_6']), near(), L);
    if (n === 'zoya') V.play(V.pick('zoya', ['zoya_1', 'zoya_2', 'zoya_3']), near(), L);
    if (n === 'cowshit') V.play(V.pick('komynini', ['komynini_1', 'komynini_2']), near(), L);
  }
  // every frame, after the director: keep a scare moving if the director didn't update this frame
  update(dt, moving) {
    const D = this.o.director;
    if (this.t > 0) {
      this.t -= dt;
      if (!this.ran && dt > 0) { D.torchOut = Math.max(0, D.torchOut - dt); D.updateFigure?.(dt); D.updateFollower?.(moving, dt); D.lastPos?.copy(this.o.listener().pos); D.wasMoving = moving; }
    }
    this.ran = false;
  }
  reset() { clearTimeout(this.lightsT); if (this.lightsPrev != null) { this.o.setLights(this.lightsPrev); this.lightsPrev = null; } this.t = 0; }
}
