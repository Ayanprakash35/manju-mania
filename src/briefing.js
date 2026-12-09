// "Before you play": a four-page guide shown when you press New game (and from the title / pause menus as
// How to play). It is written in-world, as your roommate's notebook, but says plainly what the game is: the three
// stages, every item (what it does, where it is, how to use it), who is out there and how each one gets you, and the
// controls. One idea per page, pictures next to the words, skippable from every page, and it remembers if you'd
// rather not see it again.
import { icon } from './icons.js';

const KEY = 'manju.briefing.skip';
const k = (t) => `<kbd>${t}</kbd>`;

const PAGES = [
  {
    tab: 'tonight',
    h: 'tonight',
    body: () => `
      <p>9:52. you never handed your stuff in.</p>
      <p>manju took all of it and threw it around the hostel.</p>
      <p class="big">get it back. all of it.</p>
      <p>after that… we'll see.</p>
      <p class="sp"></p>
      <div class="facts">
        <div><span class="hearts"><i></i><i></i><i></i><i></i><i></i></span>5 hearts. they don't come back on their own.</div>
        <div><span class="skulls"><i></i><i></i><i></i></span>3 lives. then you're expelled.</div>
        <div><span class="safe">15</span>our room. nobody gets you in here.</div>
      </div>`,
  },
  {
    tab: 'my stuff',
    h: 'my stuff',
    body: () => `
      <div class="items">
        ${[
          ['laptop', 'laptop', 'has the map on it.'],
          ['tablet', 'tablet', 'find my is on it. get this one first.'],
          ['music', 'music player', 'loud. people come to listen.'],
          ['mask', 'face mask', 'someone on the first floor talks too much.'],
          ['food', 'food', 'choco pies on your bed. something downstairs likes them too.'],
        ].map(([id, n, d]) => `<div class="it"><img alt="" src="${icon(id, 4)}"><div><b>${n}</b><span>${d}</span></div></div>`).join('')}
      </div>
      <p>stuck? ask me. i see things.</p>`,
  },
  {
    tab: 'them',
    h: 'them',
    body: (P) => `
      <div class="who">
        ${[
          ['manju', 'manju', 'every floor. you only see him in the light. he sees your torch.'],
          ['mutty', 'mutty', 'ground floor. you\'ll hear him before you see him.'],
          ['zoya', 'dr zoya', 'first floor. she doesn\'t chase. she calls.'],
          ['komynini', 'me', 'on my bed, on my reels. close the door.'],
        ].map(([id, n, d]) => `<div class="p"><div class="face" style="background-image:url(${P(id) || ''})"></div><div><b>${n}</b><span>${d}</span></div></div>`).join('')}
      </div>`,
  },
  {
    tab: 'keys',
    h: 'keys',
    body: () => `
      <table class="keys">
        ${[['W A S D', 'walk'], ['Shift', 'run (loud)'], ['C', 'crouch (quiet)'], ['F', 'torch'], ['E', 'pick up, talk, doors'], ['1–5', 'your stuff'], ['Click', 'use it'], ['M', 'big map'], ['Esc', 'pause']]
          .map(([a, b]) => `<tr><td>${a.split(' ').map((x) => k(x)).join('')}</td><td>${b}</td></tr>`).join('')}
      </table>
      <p>the notepad in the corner keeps track. good luck.</p>`,
  },
];

export class Briefing {
  // o: { portrait(id) -> data URL, tick() }
  constructor(o = {}) {
    this.o = o; this.page = 0; this.onStart = null;
    const el = this.el = document.createElement('div');
    el.id = 'brief'; el.hidden = true;
    el.innerHTML = `<div class="book"><div class="tabs"></div><div class="sheet"><div class="tape"></div><div class="hd"><span class="by">cowshit's notes</span><span class="pg"></span></div><h2></h2><div class="body"></div></div>
      <div class="nav"><label class="again"><input type="checkbox"> don't show before every new game</label><span class="sp"></span><button class="back">back</button><button class="next">next</button><button class="go">start the night</button></div></div>`;
    document.body.appendChild(el);
    this.tabsEl = el.querySelector('.tabs');
    PAGES.forEach((p, i) => { const b = document.createElement('button'); b.textContent = p.tab; b.addEventListener('click', () => { this.go(i); this.o.tick?.(); }); this.tabsEl.appendChild(b); });
    el.querySelector('.back').addEventListener('click', () => { this.go(this.page - 1); this.o.tick?.(); });
    el.querySelector('.next').addEventListener('click', () => { this.go(this.page + 1); this.o.tick?.(); });
    el.querySelector('.go').addEventListener('click', () => this.start());
    this.chk = el.querySelector('.again input');
    this.chk.addEventListener('change', () => { try { localStorage.setItem(KEY, this.chk.checked ? '1' : '0'); } catch { /* private mode */ } });
    addEventListener('keydown', (e) => {
      if (this.el.hidden) return;
      e.stopPropagation();
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.go(this.page + 1);
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.go(this.page - 1);
      else if (e.code === 'Escape') this.close();
      else if (e.code === 'Enter') { if (this.page < PAGES.length - 1 && this.onStart == null) this.go(this.page + 1); else if (this.onStart) this.start(); }
    }, true);
  }
  get skip() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }
  get open() { return !this.el.hidden; }
  // mode 'new': shown before a new game, with "start the night" (onStart runs on that click, a user gesture, so the
  // pointer lock works); 'view': read from the menus, with "close"
  show(mode = 'view', onStart = null) {
    this.onStart = mode === 'new' ? onStart : null;
    this.el.classList.toggle('view', mode !== 'new');
    this.el.querySelector('.go').textContent = mode === 'new' ? 'start the night' : 'close';
    this.chk.checked = this.skip;
    this.el.hidden = false; this.go(0);
  }
  go(i) {
    this.page = Math.max(0, Math.min(PAGES.length - 1, i));
    const p = PAGES[this.page], P = (id) => this.o.portrait?.(id);
    this.el.querySelector('h2').textContent = p.h;
    this.el.querySelector('.body').innerHTML = p.body(P);
    this.el.querySelector('.pg').textContent = `${this.page + 1} / ${PAGES.length}`;
    [...this.tabsEl.children].forEach((b, j) => b.classList.toggle('on', j === this.page));
    this.el.querySelector('.back').disabled = this.page === 0;
    this.el.querySelector('.next').hidden = this.page === PAGES.length - 1;
    const sheet = this.el.querySelector('.sheet'); sheet.classList.remove('flip'); void sheet.offsetWidth; sheet.classList.add('flip');
  }
  start() {
    const fn = this.onStart; this.close();
    fn?.();
  }
  close() { this.el.hidden = true; this.onStart = null; }
}
