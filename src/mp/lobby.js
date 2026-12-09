// The multiplayer lobby (title menu → Multiplayer): pick a name, create a room (mode + how many players) or join one
// with its code, then the room screen: the code to share, who's in (colour, ready), the host's settings, the hide and
// seek seeker vote, and Start. Styles: #lobby in src/ui.css.
import { colourOf } from './peers.js';
import { validCode } from './net.js';

const NAME_KEY = 'manju.mp.name';
const MODES = {
  friends: { title: 'Friends', sub: 'the story, together.  up to 3.', max: 3 },
  hide: { title: 'Hide and seek', sub: 'up to 12.  seven minutes.', max: 12 },
};
const VOTES = [
  ['npc', 'NPCs', 'Manju, Mutty and Zoya hunt you'],
  ['players', 'Players', 'Mutty picks a seeker in the courtyard'],
  ['both', 'Both', 'a player seeker and the NPCs'],
  ['infected', 'Infected', 'NPCs first; caught means you seek too'],
];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Lobby {
  // o: { net, tick(), onClose(), onStartClick() }
  constructor(o) {
    this.o = o; this.net = o.net; this.mode = 'friends'; this.max = 3; this.err = ''; this.busy = false;
    this.el = document.createElement('div'); this.el.id = 'lobby'; this.el.hidden = true; document.body.appendChild(this.el);
    this.el.addEventListener('click', (e) => this.click(e));
    this.el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.target.name === 'code') this.join(); if (e.key === 'Escape') this.back(); });
    this.net.on('room', () => this.render());
    this.net.on('host', () => this.render());
    this.net.on('close', () => { if (!this.el.hidden || this.screen === 'room') { this.err = 'Lost connection to the room.'; this.screen = 'home'; this.render(); } });
  }
  get name() { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } }
  set name(v) { try { localStorage.setItem(NAME_KEY, v); } catch {} }
  get open() { return !this.el.hidden; }

  show(screen = this.net.connected ? 'room' : 'home') { this.screen = screen; this.err = ''; this.el.hidden = false; document.body.classList.add('inlobby'); this.render(); }
  hide() { this.el.hidden = true; document.body.classList.remove('inlobby'); }

  render() {
    if (this.el.hidden) return;
    const r = this.net.room;
    if (this.screen === 'room' && r) return this.renderRoom(r);
    if (this.screen === 'starting') return this.renderStarting();
    if (this.screen === 'create') return this.renderCreate();
    if (this.screen === 'join') return this.renderJoin();
    this.screen = 'home';
    // first: create or join
    this.el.innerHTML = `<div class="box">
      <h2>MULTIPLAYER</h2>
      <div class="modes">
        <button data-act="tocreate"><b>Create a room</b><small>pick a game mode, then share the code.</small></button>
        <button data-act="tojoin"><b>Join a room</b><small>you need a friend's room code.</small></button>
      </div>
      <p class="err">${esc(this.err)}</p>
      <button class="back" data-act="back">back</button>
    </div>`;
  }
  // create: the game mode (fixed once the room exists) and how many players, then the room
  renderCreate() {
    const m = MODES[this.mode];
    this.el.innerHTML = `<div class="box">
      <h2>CREATE A ROOM</h2>
      ${this.name ? `<p class="dim">playing as <b>${esc(this.name)}</b></p>` : `<label class="row"><span class="k">your name</span><input name="name" maxlength="16" placeholder="who are you?" autocomplete="off" spellcheck="false"></label>`}
      <div class="sec">GAME MODE</div>
      <div class="modes">${Object.entries(MODES).map(([k, v]) => `<button data-mode="${k}" class="${k === this.mode ? 'on' : ''}"><b>${v.title}</b><small>${v.sub}</small></button>`).join('')}</div>
      <div class="row"><span class="k">players</span><span class="step"><button data-max="-1">-</button><b>${this.max}</b><button data-max="1">+</button></span><span class="dim">max ${m.max}</span></div>
      <p class="dim">the game mode can't be changed once the room is made.</p>
      <button class="go" data-act="create" ${this.busy ? 'disabled' : ''}>&gt; create room</button>
      <p class="err">${esc(this.err)}</p>
      <button class="back" data-act="back">back</button>
    </div>`;
  }
  // join: just your name and the code
  renderJoin() {
    this.el.innerHTML = `<div class="box">
      <h2>JOIN A ROOM</h2>
      <label class="row"><span class="k">your name</span><input name="name" maxlength="16" placeholder="who are you?" value="${esc(this.name)}" autocomplete="off" spellcheck="false"></label>
      <label class="row"><span class="k">room code</span><input name="code" maxlength="6" placeholder="CODE" class="code" value="${esc(this.codeVal || '')}" autocomplete="off" spellcheck="false"></label>
      <button class="go" data-act="join" ${this.busy ? 'disabled' : ''}>&gt; join</button>
      <p class="err">${esc(this.err)}</p>
      <button class="back" data-act="back">back</button>
    </div>`;
    setTimeout(() => this.el.querySelector(this.name ? 'input[name=code]' : 'input[name=name]')?.focus(), 30);
  }
  renderRoom(r) {
    const me = this.net.id, host = r.hostId === me, s = r.settings, m = MODES[s.mode];
    const others = r.players.filter((p) => p.id !== r.hostId);
    const allReady = others.every((p) => p.ready);
    const players = [...r.players].sort((a, b) => a.slot - b.slot).map((p) => `<li style="--c:${colourOf(p.slot)}"><i></i><span class="nm">${esc(p.name)}${p.id === me ? ' <em>(you)</em>' : ''}</span>${p.id === r.hostId ? '<span class="tag">host</span>' : p.ready ? '<span class="tag ok">ready</span>' : '<span class="tag dim">not ready</span>'}</li>`).join('');
    const empty = Array.from({ length: Math.max(0, s.max - r.players.length) }, () => '<li class="empty"><i></i><span class="nm">empty</span></li>').join('');
    const mine = r.players.find((p) => p.id === me);
    const votes = s.mode !== 'hide' ? '' : `<div class="sec">WHO SEEKS?  <span class="dim">vote</span></div><div class="votes">${VOTES.map(([k, t, sub]) => `<button data-vote="${k}" class="${mine?.vote === k ? 'on' : ''}"><b>${t}</b><span class="n">${r.votes[k] || ''}</span><small>${sub}</small></button>`).join('')}</div>`;
    this.el.innerHTML = `<div class="box room">
      <h2>ROOM <button class="codebig" data-act="copy" title="copy">${esc(r.code)}</button></h2>
      <p class="dim share">give your friends this code.  multiplayer &gt; join.</p>
      <div class="row"><span class="k">mode</span><b>${m.title}</b>
        <span class="k sp">players</span>${host ? `<span class="step"><button data-cfgmax="-1">-</button><b>${s.max}</b><button data-cfgmax="1">+</button></span>` : `<b>${s.max}</b>`}</div>
      <ul class="plist">${players}${empty}</ul>
      ${votes}
      <p class="err">${esc(this.err)}</p>
      <div class="acts">
        ${host ? `<button class="go" data-act="start" ${allReady ? '' : 'title="not everyone is ready"'}>&gt; start${allReady ? '' : ' anyway'}</button>` : `<button class="go" data-act="ready">&gt; ${mine?.ready ? 'not ready' : 'ready'}</button>`}
        <button class="back" data-act="leave">leave room</button>
      </div>
    </div>`;
  }
  renderStarting() {
    this.el.innerHTML = `<div class="box starting"><h2>${this.startTitle || 'STARTING'}</h2><p>${this.startSub || ''}</p><button class="go big" data-act="play">&gt; click to play</button></div>`;
  }
  // the match has started on the server: one click from the player locks the mouse and drops them in
  starting(title, sub) { this.startTitle = title; this.startSub = sub; this.show('starting'); }

  async click(e) {
    const b = e.target.closest('button'); if (!b) return;
    this.o.tick?.();
    const net = this.net, nameEl = this.el.querySelector('input[name=name]');
    if (nameEl) this.name = nameEl.value.trim();
    const codeEl = this.el.querySelector('input[name=code]'); if (codeEl) this.codeVal = codeEl.value.trim().toUpperCase();
    if (b.dataset.mode) { this.mode = b.dataset.mode; this.max = MODES[this.mode].max; this.render(); return; }
    if (b.dataset.max) { this.max = Math.max(1, Math.min(MODES[this.mode].max, this.max + Number(b.dataset.max))); this.render(); return; }
    if (b.dataset.cfgmax) { net.send({ t: 'cfg', max: net.room.settings.max + Number(b.dataset.cfgmax) }); return; }
    if (b.dataset.vote) { net.send({ t: 'vote', v: b.dataset.vote }); return; }
    const act = b.dataset.act;
    if (act === 'back') return this.back();
    if (act === 'tocreate' || act === 'tojoin') { this.err = ''; this.screen = act === 'tocreate' ? 'create' : 'join'; this.render(); return; }
    if (act === 'create') {
      if (!this.needName()) return;
      await this.attempt(() => net.create(this.name, this.mode, this.max));
    }
    if (act === 'join') this.join();
    if (act === 'copy') { navigator.clipboard?.writeText(net.room.code).catch(() => {}); b.classList.add('copied'); setTimeout(() => b.classList.remove('copied'), 900); }
    if (act === 'ready') { const me = net.room.players.find((p) => p.id === net.id); net.send({ t: 'set', ready: !me?.ready }); }
    if (act === 'start') net.send({ t: 'start' });
    if (act === 'leave') { net.close(); this.screen = 'home'; this.render(); this.o.onLeave?.(); }
    if (act === 'play') this.o.onStartClick?.();
  }
  needName() { if (this.name) return true; this.err = 'Type a name first.'; this.render(); this.el.querySelector('input[name=name]')?.focus(); return false; }
  async join() {
    if (!this.needName()) return;
    const code = (this.el.querySelector('input[name=code]')?.value || '').trim().toUpperCase();
    if (!validCode(code)) { this.err = 'Room codes are 4 letters/numbers.'; this.render(); return; }
    await this.attempt(() => this.net.join(code, this.name));
  }
  async attempt(fn) {
    this.busy = true; this.err = ''; this.render();
    try { await fn(); this.screen = 'room'; } catch (e) { this.err = e.message || 'Something went wrong.'; }
    this.busy = false; this.render();
  }
  back() {
    if (this.screen === 'starting' || (this.screen === 'room' && this.net.connected)) return;
    if (this.screen === 'create' || this.screen === 'join') { this.err = ''; this.screen = 'home'; this.render(); return; }   // back to create / join
    this.hide(); this.o.onClose?.();
  }
}
