// The single-player leaderboard: fastest finished runs (New game → asleep in your bed), best time per name.
// Runtime-agnostic like room.js: the Cloudflare Worker keeps the list in a Durable Object (server/worker.js), the
// local server in scores.local.json (tools/serve.mjs).
//   GET  /api/scores                      → { top: [{ name, ms, deaths, at }] }   (fastest first)
//   POST /api/scores { name, ms, deaths } → { rank, best, top }                   (rank: 1-based place of your best)
export const KEEP = 200, SHOW = 25;
const MIN_MS = 3 * 60 * 1000, MAX_MS = 6 * 3600 * 1000;      // nobody finishes the story in under three minutes

export function cleanName(s) { return String(s ?? '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16); }

// list: stored entries (fastest first). Returns { list, rank, best } or { error }.
export function addScore(list, body) {
  const name = cleanName(body?.name), ms = Math.round(Number(body?.ms)), deaths = Math.max(0, Math.min(99, Math.round(Number(body?.deaths) || 0)));
  if (!name) return { error: 'name' };
  if (!Number.isFinite(ms) || ms < MIN_MS || ms > MAX_MS) return { error: 'time' };
  const key = name.toLowerCase();
  list = Array.isArray(list) ? list.slice() : [];
  const i = list.findIndex((e) => e.name.toLowerCase() === key);
  if (i < 0 || ms < list[i].ms) {
    if (i >= 0) list.splice(i, 1);
    list.push({ name, ms, deaths, at: Date.now() });
    list.sort((a, b) => a.ms - b.ms || a.at - b.at);
    list = list.slice(0, KEEP);
  }
  const at = list.findIndex((e) => e.name.toLowerCase() === key);
  return { list, rank: at < 0 ? null : at + 1, best: at < 0 ? null : list[at].ms };
}
export const top = (list) => (Array.isArray(list) ? list : []).slice(0, SHOW);
