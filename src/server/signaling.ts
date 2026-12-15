import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from '../utils/roomCode';
import { sanitizeDisplayName, type ClientToServerMessage, type ServerToClientMessage } from '../utils/callState';

export interface PeerSocket {
  send(data: string): void;
}

interface EphemeralRoom {
  code: string;
  caller: { socket: PeerSocket; name: string };
  receiver: { socket: PeerSocket; name: string } | null;
}

/**
 * In-memory ephemeral room registry.
 * Nothing is written to disk, database, or logs—rooms vanish immediately when peers disconnect.
 */
export class EphemeralRoomRegistry {
  private rooms = new Map<string, EphemeralRoom>();
  private socketToRoom = new Map<PeerSocket, string>();

  get activeRoomCount(): number {
    return this.rooms.size;
  }

  hasRoom(code: string): boolean {
    return this.rooms.has(normalizeRoomCode(code));
  }

  private sendJson(socket: PeerSocket, msg: ServerToClientMessage): void {
    try {
      socket.send(JSON.stringify(msg));
    } catch {
      // Ignore send errors on closing sockets
    }
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = generateRoomCode();
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    return generateRoomCode();
  }

  handleMessage(socket: PeerSocket, raw: string): void {
    let parsed: ClientToServerMessage;
    try {
      parsed = JSON.parse(raw) as ClientToServerMessage;
    } catch {
      this.sendJson(socket, { type: 'error', message: 'Invalid signaling payload.' });
      return;
    }

    if (!parsed || typeof parsed.type !== 'string') {
      this.sendJson(socket, { type: 'error', message: 'Unsupported message format.' });
      return;
    }

    switch (parsed.type) {
      case 'create-room': {
        this.removeSocket(socket, 'Room replaced by new call');
        const code = this.generateUniqueCode();
        const callerName = sanitizeDisplayName(parsed.displayName ?? '', 'Caller');
        this.rooms.set(code, {
          code,
          caller: { socket, name: callerName },
          receiver: null,
        });
        this.socketToRoom.set(socket, code);
        this.sendJson(socket, { type: 'room-created', roomCode: code });
        break;
      }

      case 'join-room': {
        const code = normalizeRoomCode(parsed.roomCode ?? '');
        if (!isValidRoomCode(code)) {
          this.sendJson(socket, {
            type: 'error',
            message: 'Please enter a valid 6-character room code.',
          });
          return;
        }
        const room = this.rooms.get(code);
        if (!room) {
          this.sendJson(socket, {
            type: 'error',
            message: 'Room not found or call has already ended.',
          });
          return;
        }
        if (room.caller.socket === socket) {
          this.sendJson(socket, {
            type: 'error',
            message: 'You are already hosting this room.',
          });
          return;
        }
        if (room.receiver !== null && room.receiver.socket !== socket) {
          this.sendJson(socket, {
            type: 'error',
            message: 'This call already has two participants.',
          });
          return;
        }

        this.removeSocket(socket, 'Joined another room');
        const receiverName = sanitizeDisplayName(parsed.displayName ?? '', 'Receiver');
        room.receiver = { socket, name: receiverName };
        this.socketToRoom.set(socket, code);

        this.sendJson(socket, {
          type: 'room-joined',
          roomCode: code,
          peerName: room.caller.name,
        });
        this.sendJson(room.caller.socket, {
          type: 'peer-joined',
          roomCode: code,
          peerName: receiverName,
        });
        break;
      }

      case 'signal': {
        const peer = this.getOtherPeer(socket, parsed.roomCode);
        if (!peer) return;
        this.sendJson(peer.socket, {
          type: 'signal',
          payload: parsed.payload,
        });
        break;
      }

      case 'peer-state': {
        const peer = this.getOtherPeer(socket, parsed.roomCode);
        if (!peer) return;
        this.sendJson(peer.socket, {
          type: 'peer-state',
          isMuted: Boolean(parsed.isMuted),
          isVideoOff: Boolean(parsed.isVideoOff),
          displayName: sanitizeDisplayName(parsed.displayName ?? '', 'Peer'),
          activeEffectLabel: parsed.activeEffectLabel,
        });
        break;
      }

      case 'reaction': {
        const peer = this.getOtherPeer(socket, parsed.roomCode);
        if (!peer) return;
        const emoji = String(parsed.emoji ?? '').slice(0, 8);
        if (!emoji) return;
        this.sendJson(peer.socket, { type: 'reaction', emoji });
        break;
      }

      case 'leave-room': {
        this.removeSocket(socket, 'The other person ended the call.');
        break;
      }

      case 'ping': {
        this.sendJson(socket, { type: 'pong' });
        break;
      }
    }
  }

  removeSocket(socket: PeerSocket, reason = 'The other person left the call.'): void {
    const code = this.socketToRoom.get(socket);
    if (!code) return;
    this.socketToRoom.delete(socket);

    const room = this.rooms.get(code);
    if (!room) return;

    if (room.caller.socket === socket) {
      if (room.receiver) {
        this.socketToRoom.delete(room.receiver.socket);
        this.sendJson(room.receiver.socket, { type: 'peer-left', reason });
      }
      this.rooms.delete(code);
    } else if (room.receiver && room.receiver.socket === socket) {
      this.socketToRoom.delete(room.caller.socket);
      this.sendJson(room.caller.socket, { type: 'peer-left', reason });
      this.rooms.delete(code);
    }
  }

  private getOtherPeer(
    socket: PeerSocket,
    rawCode: string,
  ): { socket: PeerSocket; name: string } | null {
    const code = normalizeRoomCode(rawCode ?? '');
    const room = this.rooms.get(code);
    if (!room) return null;
    if (room.caller.socket === socket) {
      return room.receiver;
    }
    if (room.receiver && room.receiver.socket === socket) {
      return room.caller;
    }
    return null;
  }
}
