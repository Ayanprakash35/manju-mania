// Multiplayer, top level: the connection (net.js), the lobby screen (lobby.js) and the other players' bodies
// (peers.js), and the few hooks main.js needs:
//   mp.open()                        the lobby (title menu → Multiplayer)
//   mp.inMatch / mp.match            a match is running: { mode: 'friends' | 'hide', seed, roster, seekerType, hostId }
//   mp.update(dt, local)             every frame while playing: sends your state, moves everyone else
//   mp.leave()                       quit the room (quitting to the menu mid-match)
// main.js passes callbacks: onStart(match) when you click into a started match, onLobby() when the host takes everyone
// back to the lobby, onDisconnect() if the connection drops mid-match, onClose() when you back out of the lobby.
import { Net } from './net.js';
import { Lobby } from './lobby.js';
import { Peers } from './peers.js';

export class Multiplayer {
  constructor(o) {
    this.o = o; this.match = null; this.playing = false;
    this.net = new Net();
    this.peers = new Peers({ scene: o.scene, camera: o.camera, retro: o.retro, getCollider: o.getCollider });
    this.lobby = new Lobby({
      net: this.net, tick: o.tick,
      onClose: () => o.onClose?.(),
      onLeave: () => this.drop(),
      onStartClick: () => { this.lobby.hide(); this.playing = true; o.onStart?.(this.match); },
    });
    const n = this.net;
    n.on('room', (m) => { if (this.match) this.peers.sync(m.room.players, n.id); });
    n.on('start', (m) => {
      this.match = { mode: m.mode, seed: m.seed, roster: m.roster, seekerType: m.seekerType, hostId: m.hostId };
      this.peers.sync(m.roster, n.id);
      const others = m.roster.length - 1;
      if (m.mode === 'hide') this.lobby.starting('HIDE AND SEEK', `${m.roster.length} players.  seeker: ${{ npc: 'the NPCs', players: 'a player (Mutty picks)', both: 'a player and the NPCs', infected: 'infected' }[m.seekerType]}.`);
      else this.lobby.starting('FRIENDS', others ? `you and ${others} other${others > 1 ? 's' : ''}.  everyone wakes up in room 15.` : 'just you for now.');
    });
    n.on('s', (m) => this.peers.state(m));
    n.on('left', (m) => this.peers.remove(m.id));
    n.on('lobby', () => { const was = this.playing; this.match = null; this.playing = false; this.peers.clear(); if (was) o.onLobby?.(); this.lobby.show('room'); });
    n.on('close', () => { const was = this.playing || this.match; this.drop(); if (was) o.onDisconnect?.(); });
  }
  get inMatch() { return !!this.match && this.playing; }
  get isHost() { return this.net.isHost; }
  get id() { return this.net.id; }
  open() { this.lobby.show(); }
  // local: { p: [x, y, z] feet, yaw, pi, sp, cr, air, tr, act, gone, notag }
  update(dt, local) {
    if (!this.inMatch) return;
    if (local) this.net.state(local);
    this.peers.update(dt);
  }
  drop() { this.match = null; this.playing = false; this.peers.clear(); }
  leave() { this.net.close(); this.drop(); }
}
