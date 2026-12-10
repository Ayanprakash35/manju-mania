// The game master's side of the server (tools/gm.html; nothing in the game links to it): the admin-key check and the
// list of live rooms. Used by the Cloudflare worker (server/worker.js) and the local server (tools/serve.mjs).
//
// The key is the server's ADMIN_KEY secret (`npx wrangler secret put ADMIN_KEY`; locally the ADMIN_KEY env var).
// No key set, or one shorter than 12 characters → the game master is switched off.
export function keyOk(given, key) {
  if (typeof given !== 'string' || typeof key !== 'string' || key.length < 12 || given.length !== key.length) return false;
  let d = 0; for (let i = 0; i < key.length; i++) d |= given.charCodeAt(i) ^ key.charCodeAt(i);   // same time for any wrong key
  return d === 0;
}
// "Authorization: Bearer <key>"
export const bearerOk = (req, key) => keyOk((req.headers.get?.('authorization') ?? req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''), key);

// rooms: { code: summary } (see Room.report). A room that hasn't said anything for 6 hours is dropped.
const STALE = 6 * 3600e3;
export function applyReport(rooms, r, now = Date.now()) {
  if (!r || typeof r.code !== 'string') return rooms;
  if (r.gone) delete rooms[r.code]; else rooms[r.code] = { ...r, at: now };
  for (const [c, v] of Object.entries(rooms)) if (now - v.at > STALE) delete rooms[c];
  return rooms;
}
export const roomList = (rooms) => Object.values(rooms).sort((a, b) => b.at - a.at);

// the game master page runs on this computer (./run.sh → localhost:8080/tools/gm.html) and talks to the live server
export function cors(origin) {
  const ok = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
  return ok ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST', vary: 'origin' } : {};
}

// what the game master can send (src/mp/haunt.js plays them), and the checked, trimmed message a player gets
export const GM_KINDS = new Set(['scare', 'torch', 'lights', 'manju', 'sound', 'say', 'banner', 'kick']);
export function gmOut(m) {
  const out = { t: 'gm', k: m.k };
  if (m.n != null) out.n = String(m.n).slice(0, 24);
  if (m.text != null) out.text = String(m.text).slice(0, 200);
  if (m.who != null) out.who = String(m.who).slice(0, 24);
  if (m.sub != null) out.sub = String(m.sub).slice(0, 120);
  if (m.secs != null) out.secs = Math.max(1, Math.min(60, Number(m.secs) || 10));
  return out;
}
