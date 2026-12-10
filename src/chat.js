// The chat box (bottom left). Server side: server/chat.js.
//   In a multiplayer room (the lobby or a match): talk to everyone in the room. Tab switches to "admin": a message only
//   the admin sees (the game master page, tools/gm.html), who can answer.
//   Single player, while you're playing: messages go to the admin.
// In a match / a game press T to type, Enter sends, Esc closes. In the room lobby the box is always there.
import { colourOf } from './mp/peers.js';

const KEEP = 40, FADE = 14000;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Chat {
  // o: { mp, solo, where() → 'lobby' | 'room' | 'solo' | null, onOpen() (let go of the movement keys) }
  constructor(o) {
    this.o = o; this.isOpen = false; this.ch = 'room'; this.lines = [];
    const el = this.el = document.createElement('div'); el.id = 'chat'; el.hidden = true;
    el.innerHTML = '<div class="log"></div><label class="row"><span class="ch"></span><input maxlength="160" spellcheck="false" autocomplete="off" placeholder="say something"></label><div class="help"></div>';
    document.body.appendChild(el);
    this.log = el.querySelector('.log'); this.input = el.querySelector('input'); this.chEl = el.querySelector('.ch'); this.help = el.querySelector('.help');
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();                                 // typing doesn't walk you around
      if (e.key === 'Enter') { e.preventDefault(); this.send(this.input.value); this.input.value = ''; if (this.where() !== 'lobby') this.close(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'Tab') { e.preventDefault(); if (this.inRoom()) { this.ch = this.ch === 'room' ? 'admin' : 'room'; this.label(); } }
    });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
    this.input.addEventListener('focus', () => { if (!this.isOpen) this.open(); });
    this.input.addEventListener('blur', () => { if (this.isOpen && this.where() !== 'lobby') setTimeout(() => this.close(), 0); });
    addEventListener('keydown', (e) => {                   // T opens it (not while typing somewhere else)
      if (this.isOpen || e.repeat || e.code !== 'KeyT' || !this.where() || this.where() === 'lobby') return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.getElementById('devcon')?.hidden === false) return;
      e.preventDefault(); e.stopPropagation(); this.open();
    }, true);
    o.mp.net.on('chat', (m) => this.add(m));
    this.tick = setInterval(() => this.refresh(), 400);
  }
  where() { return this.o.where(); }
  inRoom() { const w = this.where(); return w === 'lobby' || w === 'room'; }
  open() {
    if (!this.where()) return;
    this.isOpen = true; this.el.classList.add('open'); this.o.onOpen?.();
    if (!this.inRoom()) this.ch = 'admin';
    this.label(); this.refresh();
    if (document.activeElement !== this.input) this.input.focus();
  }
  close() { this.isOpen = false; this.el.classList.remove('open'); if (document.activeElement === this.input) this.input.blur(); this.refresh(); }
  label() {
    const admin = this.ch === 'admin' || !this.inRoom();
    this.chEl.textContent = admin ? 'to admin' : 'room'; this.el.classList.toggle('admin', admin);
    this.input.placeholder = admin ? 'a message for the admin' : 'say something to the room';
    this.help.textContent = this.inRoom() ? (admin ? 'Tab: back to the room' : 'Tab: message the admin') : '';
  }
  send(raw) {
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, 160); if (!text) return;
    if (this.inRoom()) { this.o.mp.net.send(this.ch === 'admin' ? { t: 'chat', to: 'admin', text } : { t: 'chat', text }); return; }
    if (!this.o.solo.chat(text)) this.add({ sys: true, text: 'not connected to the server, try again in a bit' });
  }
  add(m) {
    this.refresh();                                   // (so a message for a new room doesn't get wiped right after)
    let html;
    if (m.admin) html = `<b class="adm">ADMIN</b> ${esc(m.text)}`;
    else if (m.sys) html = `<span class="sys">${esc(m.text)}</span>`;
    else html = `<b style="color:${colourOf(m.slot ?? 0)}">${esc(m.name)}</b> ${esc(m.text)}`;
    const line = document.createElement('div'); line.innerHTML = html; line.dataset.t = Date.now();
    this.log.appendChild(line); this.lines.push(line);
    while (this.lines.length > KEEP) this.lines.shift().remove();
    this.log.scrollTop = this.log.scrollHeight;
    if (m.admin && !this.isOpen) this.el.classList.add('ping');
    this.refresh();
  }
  // shown while there's someone to talk to; old lines fade unless the box is open (or you're in the lobby)
  refresh() {
    const w = this.where();
    if (!w && this.isOpen) this.close();
    const ctx = w ? (this.inRoom() ? `room ${this.o.mp.net.code}` : 'solo') : this.ctx;   // a new room / a new game: a clean box
    if (ctx !== this.ctx) { this.ctx = ctx; for (const l of this.lines) l.remove(); this.lines = []; }
    this.el.hidden = !w; if (!w) return;
    const lobby = w === 'lobby', now = Date.now();
    this.el.classList.toggle('lobby', lobby);
    if (lobby && !this.isOpen) { this.label(); }
    for (const l of this.lines) l.classList.toggle('old', !this.isOpen && !lobby && now - Number(l.dataset.t) > FADE);
    if (this.isOpen || lobby) this.el.classList.remove('ping');
    this.help.hidden = !(this.isOpen || lobby);
    this.el.querySelector('.row').hidden = !(this.isOpen || lobby);
    if (!this.isOpen && !lobby) this.el.dataset.hint = this.inRoom() ? 'T to chat' : 'T to message the admin'; else delete this.el.dataset.hint;
  }
}
