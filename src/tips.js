// Tips, like a game's loading screens: one short line of advice whenever the screen is black or waiting.
//   tips.show({ tag, ms })   a full black tip card (after "Try again"); any key or click carries on, ← → flip
//   tips.line(el)            a tip line at the bottom of a waiting screen (title loading, the warden's notice, the
//                            multiplayer "click to play"); it moves on every 7 s, ← → flip it too
// Every tip is shown once before any comes round again (the order is kept between visits), and a tag (who got you,
// friends mode) puts a tip about it first.
export const TIPS = [
  { t: 'Room 15 is safe.  Nobody can catch you in there, and Manju gives up the chase when you duck in.' },
  { t: 'Crouch (Ctrl or C) and you make no sound at all.  Walking makes a little; sprinting is loud.' },
  { t: 'Your torch (F) lets Manju see you from nearly three times as far.  Switch it off when he\'s close.', tag: 'manju' },
  { t: 'Sprinting runs out in about 6 seconds.  Empty it completely and you\'re winded until it fills back up.' },
  { t: 'Ask Cowshit Komynini in room 15 where your stuff went.  The tablet only marks an item once he\'s told you.' },
  { t: 'Manju mutters about where he dumped your things.  Get close without him seeing you and listen.', tag: 'manju' },
  { t: 'The laptop puts a map in the corner.  M opens the big one.' },
  { t: 'Throw the music player and they go and glare at it until it stops.  It needs time to recharge.', tag: 'manju' },
  { t: 'Mutty can\'t resist food.  Select it with 5 and click to throw it.', tag: 'mutty' },
  { t: 'Right-click with food selected to eat it and get a heart back.', tag: 'mutty' },
  { t: 'Mutty never leaves the ground floor.  The stairs are your way out.', tag: 'mutty' },
  { t: 'Mutty notices torchlight and running.  Walk, and keep the torch off near the crawler.', tag: 'mutty' },
  { t: 'Zoya does no damage, but when she sees you she shouts for Manju.  Get out of her sight fast.', tag: 'zoya' },
  { t: 'Put the mask on Zoya (get close, face her, click) and she can\'t call Manju ever again.', tag: 'zoya' },
  { t: 'Shut yourself in a rest-room cubicle to hide.  Stay more than 10 seconds and Mutty comes in under the door.', tag: 'mutty' },
  { t: 'The light switches are all on the ground floor.  E, then stay there until it clicks.' },
  { t: 'Every switch you flip sticks a little longer, and the clunk brings them running.  Check the corridor first.' },
  { t: 'The more lights are on, the further they can see you.' },
  { t: 'Stuck in a wall or a corner?  R takes you back to room 15.  It only works when you really are stuck.' },
  { t: 'Three lives a run.  The third catch and you\'re expelled.' },
  { t: 'Every character goes in the book the first time you meet them.  It tells you how to get past them.' },
  { t: 'Wear headphones: footsteps and voices come from where they really are.' },
  { t: 'The leaderboard time runs from New game in real time.  Pausing still counts.' },
  { t: 'Friends: an item one of you picks up, everyone has.  Split up and search different floors.', tag: 'friends' },
  { t: 'Friends: Manju, Mutty and Zoya go after whoever is closest.  Lead them away from a friend who\'s searching.', tag: 'friends' },
  { t: 'Friends: run out of lives and you\'re straight back in with all three.  The others keep going.', tag: 'friends' },
  { t: 'T opens the chat.  In single player it goes to the admin.', tag: 'chat' },
];
const KEY = 'mm.tips';

export class Tips {
  constructor() {
    this.order = null; this.i = 0;
    try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s?.order?.length === TIPS.length) { this.order = s.order; this.i = s.i % TIPS.length; } } catch { /* private mode */ }
    if (!this.order) this.shuffle();
    this.card = document.createElement('div'); this.card.id = 'tipcard'; this.card.hidden = true;
    this.card.innerHTML = '<div class="in"><div class="k">TIP <span class="n"></span></div><p></p><div class="more">&larr; &rarr; more tips &nbsp;·&nbsp; any key to carry on</div><div class="bar"><i></i></div></div>';
    document.body.appendChild(this.card);
    this.card.addEventListener('mousedown', (e) => { e.stopPropagation(); this.hide(); });
    this.lines = new Set();
    addEventListener('keydown', (e) => {
      const flip = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
      if (!this.card.hidden) {
        if (flip) { e.preventDefault(); e.stopPropagation(); this.cardTip(flip); this.arm(6000); return; }
        if (!['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'MetaLeft'].includes(e.code)) this.hide();
        return;
      }
      if (flip) for (const l of this.lines) if (l.isConnected && l.offsetParent) { this.lineTip(l, flip); l._t = 0; }
    }, true);
    setInterval(() => { for (const l of this.lines) { if (!l.isConnected) { this.lines.delete(l); continue; } if ((l._t = (l._t || 0) + 1) >= 7) { l._t = 0; this.lineTip(l, 1); } } }, 1000);
  }
  shuffle() {
    this.order = TIPS.map((_, i) => i);
    for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.order[i], this.order[j]] = [this.order[j], this.order[i]]; }
    this.i = 0;
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify({ order: this.order, i: this.i })); } catch { /* */ } }
  // the next tip in the bag; with a tag, the first not-yet-shown one about it (if there is one left this round)
  next(tag) {
    if (tag) {
      for (let k = this.i; k < this.order.length; k++) {
        if (TIPS[this.order[k]].tag === tag) { [this.order[this.i], this.order[k]] = [this.order[k], this.order[this.i]]; break; }
      }
    }
    const n = this.order[this.i]; this.i++;
    if (this.i >= this.order.length) this.shuffle();
    this.save();
    return n;
  }
  step(cur, dir) { return dir > 0 ? this.next() : (cur - 1 + TIPS.length) % TIPS.length; }

  show({ tag = null, ms = 3200 } = {}) {
    this.cur = this.next(tag);
    this.render();
    this.card.hidden = false; this.card.classList.remove('out'); void this.card.offsetWidth; this.card.classList.add('on');
    this.arm(ms);
  }
  arm(ms) {
    clearTimeout(this.t); this.t = setTimeout(() => this.hide(), ms);
    const bar = this.card.querySelector('.bar i'); bar.style.transition = 'none'; bar.style.width = '0%'; void bar.offsetWidth;
    bar.style.transition = `width ${ms}ms linear`; bar.style.width = '100%';
  }
  cardTip(dir) { this.cur = this.step(this.cur, dir); this.render(); }
  render() {
    this.card.querySelector('p').textContent = TIPS[this.cur].t;
    this.card.querySelector('.n').textContent = `${this.cur + 1}/${TIPS.length}`;
  }
  hide() {
    if (this.card.hidden || this.card.classList.contains('out')) return;
    clearTimeout(this.t); this.card.classList.add('out'); this.card.classList.remove('on');
    setTimeout(() => { if (this.card.classList.contains('out')) this.card.hidden = true; }, 450);
  }
  get open() { return !this.card.hidden && !this.card.classList.contains('out'); }

  line(el, tag = null) {
    if (!el) return null;
    let l = el.querySelector(':scope > .tipline');
    if (!l) { l = document.createElement('div'); l.className = 'tipline'; el.appendChild(l); }
    l._cur = this.next(tag); l._t = 0; this.paint(l);
    this.lines.add(l);
    return l;
  }
  lineTip(l, dir) { l._cur = this.step(l._cur, dir); this.paint(l); }
  paint(l) {
    l.innerHTML = `<span class="k">TIP</span> ${TIPS[l._cur].t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}`;
    l.classList.remove('fresh'); void l.offsetWidth; l.classList.add('fresh');
  }
}
