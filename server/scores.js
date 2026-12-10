// The single-player leaderboard: fastest finished runs (New game → asleep in your bed), best time per name.
// Runtime-agnostic like room.js: the Cloudflare Worker keeps the list in a Durable Object (server/worker.js), the
// local server in scores.local.json (tools/serve.mjs).
//   GET    /api/scores                       → { top: [{ name, ms, deaths, at }] }   (fastest first)
//   POST   /api/scores/start                 → { run }                               (New game: the server starts the clock)
//   POST   /api/scores { name, deaths, run } → { rank, best, ms, top }               (in bed: the server stops it)
//   DELETE /api/scores { name, at? }          → { removed, top }   admin only (Authorization: Bearer <ADMIN_KEY>)
// The time is measured by the server, from the start call to the finish call, so a browser can't send a made-up
// time. That means it's real time: the pause menu and the death screen count too.
export const KEEP = 200, SHOW = 25;
const MIN_MS = 3 * 60 * 1000, MAX_MS = 6 * 3600 * 1000;      // nobody finishes the story in under three minutes
const MAX_OPEN = 2000;                                        // run tickets kept at once (oldest dropped first)

// entries taken off by hand (made before the server timed runs); they never come back
const REMOVED = [{ name: 'mubarak', at: 1796918413244 }];
const removed = (e) => REMOVED.some((r) => r.name === e.name.toLowerCase() && (r.at == null || r.at === e.at));
export const clean = (list) => (Array.isArray(list) ? list : []).filter((e) => e && typeof e.name === 'string' && !removed(e));

export function cleanName(s) { return String(s ?? '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16); }

// runs: { id: startedAt }. Adds a ticket, drops ones too old to finish; returns the id.
export function startRun(runs, now = Date.now()) {
  for (const [id, t] of Object.entries(runs)) if (now - t > MAX_MS) delete runs[id];
  const ids = Object.keys(runs); if (ids.length >= MAX_OPEN) for (const id of ids.sort((a, b) => runs[a] - runs[b]).slice(0, ids.length - MAX_OPEN + 1)) delete runs[id];
  const id = (globalThis.crypto?.randomUUID?.() || `${now}-${Math.random()}`).replace(/-/g, '').slice(0, 24);
  runs[id] = now;
  return id;
}

// list: stored entries (fastest first). Uses up the run ticket. Returns { list, rank, best, ms } or { error }.
export function addScore(list, body, runs, now = Date.now()) {
  const name = cleanName(body?.name), deaths = Math.max(0, Math.min(99, Math.round(Number(body?.deaths) || 0)));
  if (!name) return { error: 'name' };
  const id = typeof body?.run === 'string' ? body.run : '', t0 = runs?.[id];
  if (!t0) return { error: 'run' };                             // no ticket, or it was already used
  delete runs[id];
  const ms = now - t0;
  if (ms < MIN_MS || ms > MAX_MS) return { error: 'time' };
  const key = name.toLowerCase();
  list = clean(list).slice();
  const i = list.findIndex((e) => e.name.toLowerCase() === key);
  if (i < 0 || ms < list[i].ms) {
    if (i >= 0) list.splice(i, 1);
    list.push({ name, ms, deaths, at: now });
    list.sort((a, b) => a.ms - b.ms || a.at - b.at);
    list = list.slice(0, KEEP);
  }
  const at = list.findIndex((e) => e.name.toLowerCase() === key);
  return { list, ms, rank: at < 0 ? null : at + 1, best: at < 0 ? null : list[at].ms };
}

// admin: take a name's entry off (one run, if at is given)
export function removeScore(list, body) {
  const key = cleanName(body?.name).toLowerCase(), at = body?.at == null ? null : Number(body.at);
  const before = clean(list), after = before.filter((e) => !(e.name.toLowerCase() === key && (at == null || e.at === at)));
  return { list: after, removed: before.length - after.length };
}
export const top = (list) => clean(list).slice(0, SHOW);
