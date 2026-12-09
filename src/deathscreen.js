// The death screen, page one: whoever got you, full screen. Their face in dithered blood red, crawling closer, under
// TV static, with the picture tearing and a low drone and hiss. After a moment, a click or a key turns the page to the
// calmer second page that main.js has always shown (lives left, the character card, try again).
//
// Lives inside #dead (index.html): while page one is up #dead has the class "p1" and only shows .p1.
const LINES = {
  manju: ['LIGHTS OUT MEANS LIGHTS OUT.', 'I SAW YOUR TORCH FROM THE STAIRS.', 'BACK TO YOUR ROOM?  NO.'],
  mutty: ['it was under the bed the whole time', 'wet clicking, right next to your ear', 'you never heard it stop'],
  zoya: ['YOU SHOULD BE ASLEEP.', 'I HEARD YOU.  EVERYONE HEARD YOU.', 'SHH.'],
  figure: ['it was standing there the whole time', 'you looked back'],
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export class DeathScreen {
  // o: { el (#dead), book, audio }
  constructor(o) {
    this.o = o; this.el = o.el; this.on = false;
    const p = this.p1 = document.createElement('div'); p.className = 'p1';
    p.innerHTML = '<canvas class="face"></canvas><canvas class="static"></canvas><div class="scan"></div><div class="who"></div><h2></h2><p class="whisper"></p><div class="cont">click to continue</div>';
    this.el.prepend(p);
    this.face = p.querySelector('.face'); this.noise = p.querySelector('.static');
    this.noise.width = 160; this.noise.height = 90;
    p.addEventListener('click', () => this.next());
  }
  get page1() { return this.on && !this.el.hidden && this.el.classList.contains('p1'); }

  // id: who got you; title: CONFISCATED / EXPELLED
  show(id, title, over = false) {
    const p = this.p1, el = this.el;
    el.classList.add('p1'); this.on = true; this.t = 0; this.canNext = false;
    p.classList.toggle('over', over); p.classList.remove('ready');
    const lines = LINES[id] || ['it found you.'];
    p.querySelector('h2').textContent = title;
    p.querySelector('.who').textContent = (this.o.book?.entry?.(id)?.name || '').toUpperCase();
    p.querySelector('.whisper').textContent = lines[Math.floor(Math.random() * lines.length)];
    this.drawFace(id);
    this.sound(true);
    setTimeout(() => { if (this.page1) { this.canNext = true; p.classList.add('ready'); } }, 1400);
    cancelAnimationFrame(this.raf); let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (el.hidden || !this.page1) { el.classList.remove('p1'); this.stop(); return; }
      this.frame(dt); this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  next() {
    if (!this.page1 || !this.canNext) return false;
    this.el.classList.remove('p1'); this.stop();
    this.el.querySelector('#again')?.focus?.();
    return true;
  }
  stop() { this.on = false; cancelAnimationFrame(this.raf); this.sound(false); }

  // the portrait from the character book, shrunk to 64x80, crushed to four shades of red with ordered dithering
  drawFace(id) {
    const c = this.face, W = 64, H = 80; c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const url = this.o.book?.portrait?.(id); if (!url) { c.style.visibility = 'hidden'; return; }
    c.style.visibility = '';
    const img = new Image();
    img.onload = () => {
      // head-and-shoulders portraits (240x300): crop in on the face so it fills the screen; the rest whole
      const head = ['manju', 'zoya', 'bezoz'].includes(id);
      if (head) g.drawImage(img, 52, 4, 136, 170, 0, 0, W, H); else g.drawImage(img, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H), px = d.data;
      const ramp = [[0, 0, 0], [78, 6, 6], [178, 24, 16], [244, 84, 54], [255, 224, 204]];
      // auto levels (dark faces on a dark background still fill the ramp), then hard contrast
      const lum = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) lum[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
      const sorted = Float32Array.from(lum).sort(), lo = sorted[Math.floor(W * H * 0.25)], hi = Math.max(lo + 0.05, sorted[Math.floor(W * H * 0.985)]);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        let l = (lum[y * W + x] - lo) / (hi - lo);
        l = Math.min(1, Math.max(0, Math.pow(Math.max(0, l), 0.85) * 1.1));
        const v = l * (ramp.length - 1) + (BAYER[(x % 4) + (y % 4) * 4] / 16 - 0.5) * 0.9;
        const k = ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(v)))];
        px[i] = k[0]; px[i + 1] = k[1]; px[i + 2] = k[2]; px[i + 3] = 255;
      }
      g.putImageData(d, 0, 0);
    };
    img.src = url;
  }

  frame(dt) {
    this.t += dt;
    const t = this.t, f = this.face.style;
    // the face creeps closer; every so often the picture tears sideways or blows out
    const glitch = Math.random() < dt * 2.2;
    if (glitch) { this.tearT = 0.05 + Math.random() * 0.12; this.tearX = (Math.random() - 0.5) * 14; this.blow = Math.random() < 0.35; this.hit(); }
    this.tearT = Math.max(0, (this.tearT || 0) - dt);
    const tear = this.tearT > 0;
    f.transform = `translate(-50%, -50%) scale(${(1 + Math.min(t, 10) * 0.028).toFixed(3)}) translateX(${tear ? this.tearX : 0}%) skewX(${tear ? this.tearX * 0.6 : 0}deg)`;
    f.filter = tear && this.blow ? 'brightness(2.4) contrast(1.6)' : `brightness(${(1.05 + 0.2 * Math.sin(t * 31) * Math.sin(t * 7)).toFixed(2)})`;
    this.p1.classList.toggle('torn', tear);
    // TV static, 20 fps
    this.nT = (this.nT || 0) - dt;
    if (this.nT <= 0) {
      this.nT = 0.05;
      const c = this.noise, g = c.getContext('2d'), d = g.createImageData(c.width, c.height), px = d.data;
      const a = tear ? 150 : 32 + Math.sin(t * 2) * 12;
      for (let i = 0; i < px.length; i += 4) { const v = Math.random() * 255; px[i] = v; px[i + 1] = v * 0.86; px[i + 2] = v * 0.86; px[i + 3] = Math.random() < 0.5 ? a : 0; }
      const band = Math.floor(Math.random() * c.height);                                   // a bright rolling line
      for (let x = 0; x < c.width; x++) { const i = (band * c.width + x) * 4; px[i] = px[i + 1] = px[i + 2] = 230; px[i + 3] = 120; }
      g.putImageData(d, 0, 0);
    }
  }

  // a low drone and hiss under page one; a crackle when the picture tears
  sound(on) {
    const A = this.o.audio, ctx = A?.ctx; if (!ctx) return;
    const now = ctx.currentTime;
    if (!on) { if (this.snd) { const s = this.snd; this.snd = null; s.g.gain.setTargetAtTime(0, now, 0.15); setTimeout(() => s.nodes.forEach((n) => { try { n.stop(); } catch {} }), 800); } return; }
    if (this.snd) return;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(1, now + 0.4); g.connect(A.master);
    const nodes = [];
    for (const [f, v] of [[41, 0.09], [43.5, 0.08], [61.7, 0.04]]) {
      const o = ctx.createOscillator(), og = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 220; og.gain.value = v;
      o.connect(lp); lp.connect(og); og.connect(g); o.start(); nodes.push(o);
    }
    if (A.noise) {
      const n = ctx.createBufferSource(); n.buffer = A.noise; n.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.5;
      const ng = ctx.createGain(); ng.gain.value = 0.035; n.connect(bp); bp.connect(ng); ng.connect(g); n.start(); nodes.push(n);
    }
    this.snd = { g, nodes };
  }
  hit() {
    const A = this.o.audio; if (!A?.ctx || !this.snd) return;
    A.noiseHit?.(this.snd.g, 1800 + Math.random() * 2500, 0.6, 0.06 + Math.random() * 0.1, 0.18, 'bandpass');
  }
}
