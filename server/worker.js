// Cloudflare entry point (wrangler.toml). The game's files are served as static assets (dist/, from `npm run build`);
// /ws/<CODE> opens a WebSocket to that room's Durable Object, one per room code, which runs server/room.js.
import { DurableObject } from 'cloudflare:workers';
import { Room } from './room.js';

const CODE = /^[A-Z2-9]{4,6}$/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/ws\/([^/]+)$/);
    if (m) {
      const code = m[1].toUpperCase();
      if (!CODE.test(code)) return new Response('bad room code', { status: 400 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

export class RoomDO extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.room = null; }
  async fetch(req) {
    const code = new URL(req.url).pathname.split('/').pop().toUpperCase();
    this.room ||= new Room(code);
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const sock = { send: (s) => server.send(s), close: () => server.close() };
    this.room.open(sock);
    server.addEventListener('message', (e) => this.room.message(sock, typeof e.data === 'string' ? e.data : ''));
    const bye = () => this.room.close(sock);
    server.addEventListener('close', bye); server.addEventListener('error', bye);
    return new Response(null, { status: 101, webSocket: client });
  }
}
