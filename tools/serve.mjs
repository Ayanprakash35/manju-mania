// Local server for ./run.sh: the game's files (no caching, so a rebuilt model always reloads) plus the multiplayer
// rooms on /ws/<CODE>, run by the same server/room.js the Cloudflare deploy uses.
//   node tools/serve.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Room } from '../server/room.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const port = Number(process.argv[2] || process.env.PORT || 8080);
const host = process.env.HOST || '127.0.0.1';          // HOST=0.0.0.0 to let phones / other laptops on your wifi join
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };

const server = http.createServer((req, res) => {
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

const rooms = new Map();
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const m = new URL(req.url, 'http://x').pathname.match(/^\/ws\/([A-Za-z2-9]{4,6})$/);
  if (!m) { socket.destroy(); return; }
  const code = m[1].toUpperCase();
  wss.handleUpgrade(req, socket, head, (ws) => {
    let room = rooms.get(code); if (!room) rooms.set(code, room = new Room(code));
    const sock = { send: (s) => ws.send(s), close: () => ws.close() };
    room.open(sock);
    ws.on('message', (d) => room.message(sock, d.toString()));
    ws.on('close', () => { room.close(sock); if (room.empty) rooms.delete(code); });
  });
});
server.listen(port, host, () => console.log(`Manju Mania at http://localhost:${port}  (multiplayer rooms on the same port; Ctrl+C to stop)`));
