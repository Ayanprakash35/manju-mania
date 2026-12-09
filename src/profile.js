// Your name: asked once (before your first game, or from the title menu), kept in this browser, and used for the
// leaderboard and in multiplayer rooms (the lobby uses the same key). Styles: #nameask in src/ui.css.
const KEY = 'manju.mp.name';
export const cleanName = (s) => String(s ?? '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16);
export function getName() { try { return cleanName(localStorage.getItem(KEY)); } catch { return ''; } }
export function setName(n) { try { localStorage.setItem(KEY, cleanName(n)); } catch { /* private mode */ } }

let el = null;
// { title, sub, onDone(name), onCancel() } — Enter / OK saves, Escape cancels
export function askName(o = {}) {
  el?.remove();
  el = document.createElement('div'); el.id = 'nameask';
  el.innerHTML = `<div class="box"><h2>${o.title || 'your name'}</h2><p>${o.sub || 'for the leaderboard and multiplayer.  letters and numbers, up to 16.'}</p>
    <input maxlength="16" spellcheck="false" autocomplete="off" placeholder="name"><div class="row"><button class="ok">ok</button>${o.required ? '' : '<button class="no">cancel</button>'}</div><p class="err"></p></div>`;
  document.body.appendChild(el);
  const input = el.querySelector('input'), err = el.querySelector('.err');
  input.value = getName(); setTimeout(() => { input.focus(); input.select(); }, 30);
  const close = () => { el?.remove(); el = null; };
  const ok = () => { const n = cleanName(input.value); if (!n) { err.textContent = 'type a name first.'; return; } setName(n); close(); o.onDone?.(n); };
  const no = () => { close(); o.onCancel?.(); };
  el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') ok(); if (e.key === 'Escape' && !o.required) no(); });
  el.addEventListener('keyup', (e) => e.stopPropagation());
  el.querySelector('.ok').addEventListener('click', ok);
  el.querySelector('.no')?.addEventListener('click', no);
}
