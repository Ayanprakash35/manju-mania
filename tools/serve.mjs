// Local server for ./run.sh: the game's files (no caching, so a rebuilt model always reloads) plus the multiplayer
// rooms on /ws/<CODE>, run by the same server/room.js the Cloudflare deploy uses.
//   node tools/serve.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Room, HIDE } from '../server/room.js';
import { Solo } from '../server/solo.js';
import { addScore, startRun, removeScore, top } from '../server/scores.js';
import { keyOk, bearerOk, applyReport, roomList, cors } from '../server/gm.js';
import { addInbox, inboxAfter, chatText } from '../server/chat.js';

// HS_FAST=1: short hide and seek stages, for testing
if (process.env.HS_FAST) Object.assign(HIDE, { pick: 20, hide: 8, seek: 90, end: 8 });

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const port = Number(process.argv[2] || process.env.PORT || 8080);
const host = process.env.HOST || '127.0.0.1';          // HOST=0.0.0.0 to let phones / other laptops on your wifi join
// the game master (tools/gm.html): ADMIN_KEY, or on this computer only, "local-gm-key"
const ADMIN_KEY = process.env.ADMIN_KEY || (host === '127.0.0.1' ? 'local-gm-key' : null);
const registry = {}, inbox = [];                        // the game master's room list, the admin inbox
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };

const server = http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/api/scores' || req.url.split('?')[0] === '/api/scores/start') return scores(req, res);   // the leaderboard (server/scores.js)
  if (req.url.split('?')[0] === '/api/gm/rooms') {                                // the game master's room list (server/gm.js)
    const h = cors(req.headers.origin);
    if (req.method === 'OPTIONS') return res.writeHead(204, h).end();
    if (!bearerOk(req, ADMIN_KEY)) return res.writeHead(403, h).end('no');
    applyReport(registry, null);
    return res.writeHead(200, { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ rooms: roomList(registry) }));
  }
  if (req.url.split('?')[0] === '/api/gm/chat' || req.url.split('?')[0] === '/api/gm/reply') {   // the admin inbox (server/chat.js)
    const h = cors(req.headers.origin), out = (o) => res.writeHead(200, { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(o));
    if (req.method === 'OPTIONS') return res.writeHead(204, h).end();
    if (!bearerOk(req, ADMIN_KEY)) return res.writeHead(403, h).end('no');
    if (req.url.startsWith('/api/gm/chat')) return out({ msgs: inboxAfter(inbox, Number(new URL(req.url, 'http://x').searchParams.get('after')) || 0) });
    let body = ''; req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      let b = null; try { b = JSON.parse(body); } catch {}
      const text = chatText(b?.text), where = String(b?.where || '').toUpperCase();
      if (!text || !where) return out({ ok: false, msg: 'nothing to send' });
      const ok = where === 'SOLO' ? solo.adminSay(b.id, text) : !!rooms.get(where)?.adminSay(b.id ?? null, text);
      if (ok) addInbox(inbox, { from: 'admin', name: 'admin', where: where === 'SOLO' ? 'solo' : where, id: b.id ?? null, text });
      out(ok ? { ok: true } : { ok: false, msg: 'they\'re not playing any more' });
    });
    return;
  }
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(root, rel);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('File not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
});

// leaderboard, kept in scores.local.json next to the game (not committed)
const SCORES = path.join(root, 'scores.local.json');
const runs = {};                                          // leaderboard run tickets (in memory: a restart forgets them)
function scores(req, res) {
  const json = (o, st = 200) => res.writeHead(st, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(o));
  let list = []; try { list = JSON.parse(fs.readFileSync(SCORES, 'utf8')); } catch {}
  if (req.method === 'GET') return json({ top: top(list) });
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/scores/start') return json({ run: startRun(runs) });
  let body = ''; req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
  req.on('end', () => {
    let b; try { b = JSON.parse(body); } catch { return json({ error: 'json' }, 400); }
    if (req.method === 'DELETE') {
      if (!bearerOk(req, ADMIN_KEY)) return json({ error: 'no' }, 403);
      const r = removeScore(list, b); fs.writeFileSync(SCORES, JSON.stringify(r.list)); return json({ removed: r.removed, top: top(r.list) });
    }
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    const r = addScore(list, b, runs); if (r.error) return json(r, 400);
    fs.writeFileSync(SCORES, JSON.stringify(r.list)); json({ rank: r.rank, best: r.best, ms: r.ms, top: top(r.list) });
  });
}

const rooms = new Map();
const solo = new Solo();                                  // single-player games, for the game master (server/solo.js)
solo.gmKey = (k) => keyOk(k, ADMIN_KEY);
solo.onAdmin = (m) => addInbox(inbox, { ...m, from: 'player' });
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname === '/solo') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      const sock = { send: (s) => ws.send(s), close: () => ws.close() };
      ws.on('message', (d) => { const t = d.toString(); if (t === 'ping') ws.send('pong'); else solo.message(sock, t); });
      ws.on('close', () => solo.close(sock));
    });
    return;
  }
  const m = new URL(req.url, 'http://x').pathname.match(/^\/ws\/([A-Za-z2-9]{4,6})$/);
  if (!m) { socket.destroy(); return; }
  const code = m[1].toUpperCase();
  wss.handleUpgrade(req, socket, head, (ws) => {
    let room = rooms.get(code);
    if (!room) { rooms.set(code, room = new Room(code)); room.gmKey = (k) => keyOk(k, ADMIN_KEY); room.onReport = (r) => applyReport(registry, r); room.onAdmin = (m) => addInbox(inbox, { ...m, from: 'player' }); }
    const sock = { send: (s) => ws.send(s), close: () => ws.close() };
    room.open(sock);
    ws.on('message', (d) => { const t = d.toString(); if (t === 'ping') ws.send('pong'); else room.message(sock, t); });   // 'ping': the lobby keep-alive (Cloudflare answers it)
    ws.on('close', () => { room.close(sock); if (room.empty) rooms.delete(code); });
  });
});
server.listen(port, host, () => console.log(`Manju Mania at http://localhost:${port}  (multiplayer rooms on the same port; Ctrl+C to stop)`));
