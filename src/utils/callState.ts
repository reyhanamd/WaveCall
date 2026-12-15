import { isValidRoomCode, normalizeRoomCode } from './roomCode';

export type CallPhase =
  | 'lobby'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'ended';

export type CallRole = 'caller' | 'receiver' | null;

export interface ReactionItem {
  id: string;
  emoji: string;
  sender: 'local' | 'remote';
  xPercent: number;
}

export interface CallSessionState {
  phase: CallPhase;
  role: CallRole;
  roomCode: string | null;
  localName: string;
  remoteName: string;
  remoteMuted: boolean;
  remoteVideoOff: boolean;
  durationSeconds: number;
  errorMessage: string | null;
}

export type ClientToServerMessage =
  | { type: 'create-room'; displayName: string }
  | { type: 'join-room'; roomCode: string; displayName: string }
  | {
      type: 'signal';
      roomCode: string;
      payload: {
        kind: 'offer' | 'answer' | 'ice-candidate';
        sdp?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit;
      };
    }
  | {
      type: 'peer-state';
      roomCode: string;
      isMuted: boolean;
      isVideoOff: boolean;
      displayName: string;
      activeEffectLabel?: string;
    }
  | { type: 'reaction'; roomCode: string; emoji: string }
  | { type: 'leave-room'; roomCode: string }
  | { type: 'ping' };

export type ServerToClientMessage =
  | { type: 'room-created'; roomCode: string }
  | { type: 'room-joined'; roomCode: string; peerName: string }
  | { type: 'peer-joined'; roomCode: string; peerName: string }
  | {
      type: 'signal';
      payload: {
        kind: 'offer' | 'answer' | 'ice-candidate';
        sdp?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit;
      };
    }
  | {
      type: 'peer-state';
      isMuted: boolean;
      isVideoOff: boolean;
      displayName: string;
      activeEffectLabel?: string;
    }
  | { type: 'reaction'; emoji: string }
  | { type: 'peer-left'; reason: string }
  | { type: 'error'; message: string }
  | { type: 'pong' };

export const QUICK_REACTIONS = ['❤️', '😂', '🔥', '👏', '😮', '🎉'] as const;

export function createInitialCallState(localName = ''): CallSessionState {
  return {
    phase: 'lobby',
    role: null,
    roomCode: null,
    localName: localName.trim(),
    remoteName: 'Guest',
    remoteMuted: false,
    remoteVideoOff: false,
    durationSeconds: 0,
    errorMessage: null,
  };
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function validateJoinRequest(rawCode: string): {
  valid: boolean;
  normalizedCode: string;
  error: string | null;
} {
  const normalizedCode = normalizeRoomCode(rawCode);
  if (!normalizedCode) {
    return {
      valid: false,
      normalizedCode,
      error: 'Enter the 6-character room code from your caller.',
    };
  }
  if (!isValidRoomCode(normalizedCode)) {
    return {
      valid: false,
      normalizedCode,
      error: 'Room code must be 6 valid characters (letters & numbers 2-9).',
    };
  }
  return {
    valid: true,
    normalizedCode,
    error: null,
  };
}

export function parseServerMessage(raw: string): ServerToClientMessage | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) {
      return null;
    }
    const msg = parsed as { type: unknown };
    if (typeof msg.type !== 'string') {
      return null;
    }
    return parsed as ServerToClientMessage;
  } catch {
    return null;
  }
}

export function sanitizeDisplayName(name: string, fallback: string): string {
  const cleaned = name.replace(/\s+/g, ' ').trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}
