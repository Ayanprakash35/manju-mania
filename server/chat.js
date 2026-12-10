// Chat (src/chat.js is the box in the game). Two kinds:
//   room chat   in a multiplayer room, everyone in it (and a game master watching it) sees it: server/room.js
//   to admin    from anyone, single player (server/solo.js) or multiplayer: kept in the admin inbox, which the game
//               master page (tools/gm.html) reads with the admin key and answers from (/api/gm/chat, /api/gm/reply)
// Player → server: chat {text, to?: 'admin'}. Server → player: chat {id, name, slot, text} (someone in the room),
// chat {admin: true, text} (the admin), chat {sys: true, text} (a note: sent / too fast).
export const CHAT_MAX = 160, INBOX_KEEP = 300, CHAT_GAP = 700;      // characters, inbox size, ms between messages

export const chatText = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
// one message every CHAT_GAP ms per player
export function chatOk(p, now = Date.now()) { if (now - (p.chatT || 0) < CHAT_GAP) return false; p.chatT = now; return true; }

// inbox: [{n, at, from: 'player' | 'admin', name, where: 'solo' | room code, id, text}], oldest first
export function addInbox(list, m, now = Date.now()) {
  const text = chatText(m?.text); if (!text) return list;
  const where = m.where === 'solo' ? 'solo' : String(m.where || '').toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 6);
  list.push({ n: (list.at(-1)?.n || 0) + 1, at: now, from: m.from === 'admin' ? 'admin' : 'player', name: String(m.name || '').slice(0, 16),
    where, id: Number.isFinite(Number(m.id)) && m.id != null ? Number(m.id) : null, text });
  if (list.length > INBOX_KEEP) list.splice(0, list.length - INBOX_KEEP);
  return list;
}
export const inboxAfter = (list, after = 0) => list.filter((m) => m.n > after);
