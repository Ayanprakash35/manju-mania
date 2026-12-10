// Single player: a small run timer (New game → asleep in your bed, real time: the pause menu counts too) and the
// leaderboard (fastest finished runs, best per name; server/scores.js). The server times the run itself, from the
// start call at New game to the finish call in bed, so nobody can send it a made-up time. Runs where the console or
// a cheat was used still get timed here but aren't sent. Styles: #runtimer, #board in src/ui.css.
import { getName } from './profile.js';

const LOCAL = 'manju.runs';           // your own finished runs, in this browser
export const fmtTime = (ms) => {
  const t = Math.max(0, ms) / 1000, h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t % 60), d = Math.floor((t * 10) % 10);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}.${d}`;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const localRuns = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || []; } catch { return []; } };

export class Run {
  constructor() {
    this.el = document.createElement('div'); this.el.id = 'runtimer'; this.el.hidden = true; document.body.appendChild(this.el);
    this.on = false; this.done = false; this.ms = 0; this.ranked = true; this.shown = '';
  }
  // single: a single-player run (shown and ranked); multiplayer runs aren't timed
  start(single) {
    this.on = !!single; this.done = false; this.ms = 0; this.t0 = performance.now(); this.ranked = true; this.ticket = null;
    this.el.hidden = !this.on; this.el.classList.remove('unranked', 'done'); this.render();
    if (this.on) {                                   // the server starts its clock now (no ticket → the run can't be ranked)
      const mine = this.ticket = fetch('/api/scores/start', { method: 'POST' }).then((r) => r.json()).then((r) => r.run || null).catch(() => null);
      mine.then((id) => { if (this.ticket === mine && !id) this.el.title = 'couldn\'t reach the leaderboard: this run won\'t go on it'; });
    }
  }
  stop() { this.on = false; this.el.hidden = true; }
  tick(dt, counting, cheating) {
    if (!this.on || this.done) return;
    if (cheating && this.ranked) { this.ranked = false; this.el.classList.add('unranked'); this.el.title = 'console or cheats used: this run won\'t go on the leaderboard'; }
    this.ms = performance.now() - this.t0;            // real time, like the server's
    this.render();
  }
  render() { const t = fmtTime(this.ms); if (t !== this.shown) { this.shown = t; this.el.textContent = t; } }
  // you're asleep: the run is over
  async finish(deaths = 0) {
    if (!this.on || this.done) return;
    this.done = true; this.el.classList.add('done');
    const ms = Math.round(this.ms), name = getName();
    const runs = localRuns(); const prevBest = runs.length ? Math.min(...runs.map((r) => r.ms)) : Infinity;
    if (this.ranked) { runs.push({ ms, deaths, at: Date.now() }); try { localStorage.setItem(LOCAL, JSON.stringify(runs.slice(-50))); } catch {} }
    let line = `your time  <b>${fmtTime(ms)}</b>`;
    if (!this.ranked) line += '  ·  not on the leaderboard (console / cheats)';
    else {
      if (ms < prevBest && Number.isFinite(prevBest)) line += '  ·  a new best';
      if (name) {
        try {
          const run = await this.ticket;
          if (!run) throw new Error('no ticket');
          const r = await fetch('/api/scores', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, deaths, run }) }).then((x) => x.json());
          const sms = r.ms ?? ms;                          // the server's time is the one on the board
          if (r.rank) line += `  ·  #${r.rank} on the leaderboard${r.best < sms ? ` (your best is ${fmtTime(r.best)})` : ''}`;
          else if (r.error === 'run') line += '  ·  not on the leaderboard: the game was updated during your run, reload the page for the next one';
          else if (r.error === 'time') line += '  ·  not on the leaderboard (the server timed it under 3 minutes)';
          else if (r.error) line += '  ·  not on the leaderboard (' + esc(r.error) + ')';
        } catch { line += '  ·  couldn\'t reach the leaderboard (this run isn\'t on it)'; }
      }
    }
    // into the ending's last card (src/finale.js builds it a couple of seconds into the ending)
    for (let i = 0; i < 600 && this.done; i++) {          // up to 5 minutes (a slow machine plays the ending slowly)
      const fin = document.querySelector('#ending .fin');
      if (fin) { fin.querySelector('.runres')?.remove(); const p = document.createElement('p'); p.className = 'runres'; p.innerHTML = line; fin.insertBefore(p, fin.querySelector('button')); break; }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

// the leaderboard screen (title menu → Leaderboard)
let board = null;
export async function showBoard(onClose) {
  board?.remove();
  board = document.createElement('div'); board.id = 'board';
  board.innerHTML = '<div class="box"><h2>LEADERBOARD</h2><p class="sub">fastest to bed.  real time, from new game: pausing counts.</p><ol><li class="dim">loading…</li></ol><p class="mine"></p><button>back</button></div>';
  document.body.appendChild(board);
  const close = () => { board?.remove(); board = null; onClose?.(); };
  board.querySelector('button').addEventListener('click', close);
  board.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Enter') close(); });
  board.tabIndex = -1; board.focus();
  const me = getName().toLowerCase(), runs = localRuns();
  board.querySelector('.mine').textContent = runs.length ? `your best here: ${fmtTime(Math.min(...runs.map((r) => r.ms)))}  (${runs.length} finished run${runs.length > 1 ? 's' : ''})` : 'finish the story to get a time.';
  let top = [];
  try { top = (await fetch('/api/scores', { cache: 'no-store' }).then((r) => r.json())).top || []; } catch { /* offline */ }
  if (!board) return;
  board.querySelector('ol').innerHTML = top.length
    ? top.map((e, i) => `<li class="${e.name.toLowerCase() === me ? 'me' : ''}"><span class="n">${i + 1}</span><span class="nm">${esc(e.name)}</span><span class="t">${fmtTime(e.ms)}</span><span class="d">${e.deaths ? `${e.deaths} lost` : 'no lives lost'}</span></li>`).join('')
    : '<li class="dim">nobody has finished yet.  be the first.</li>';
}
