export const SIGNALING_LIMITS = {
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 24,
  PARTICIPANT_ID_MIN: 8,
  PARTICIPANT_ID_MAX: 64,
  SDP_MAX: 16384,
  CANDIDATE_MAX: 1024,
  SDP_MID_MAX: 64,
  MAX_CANDIDATES_QUERY: 50,
} as const;

export const ROOM_ID_PATTERN = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
export const PARTICIPANT_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

export function isValidParticipantId(id: string): boolean {
  return PARTICIPANT_ID_PATTERN.test(id);
}

export function createEphemeralParticipantId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  const timePart = Date.now().toString(36);
  return `p_${timePart}_${randomPart}`;
}

export interface RoomSdpPayload {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface RoomIceCandidatePayload {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

export function sanitizeSignalingName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, SIGNALING_LIMITS.DISPLAY_NAME_MAX);
  return cleaned.length >= SIGNALING_LIMITS.DISPLAY_NAME_MIN ? cleaned : fallback;
}

export function validateSdpPayload(
  sdp: RTCSessionDescriptionInit,
  expectedType: 'offer' | 'answer',
): RoomSdpPayload | null {
  if (sdp.type !== expectedType || typeof sdp.sdp !== 'string') {
    return null;
  }
  const trimmed = sdp.sdp.slice(0, SIGNALING_LIMITS.SDP_MAX);
  if (trimmed.length === 0) return null;
  return {
    type: expectedType,
    sdp: trimmed,
  };
}

export function validateIceCandidatePayload(
  candidate: RTCIceCandidateInit,
): RoomIceCandidatePayload | null {
  if (typeof candidate.candidate !== 'string') return null;
  const trimmed = candidate.candidate.trim();
  if (trimmed.length === 0 || trimmed.length > SIGNALING_LIMITS.CANDIDATE_MAX) {
    return null;
  }
  const sdpMid =
    typeof candidate.sdpMid === 'string'
      ? candidate.sdpMid.slice(0, SIGNALING_LIMITS.SDP_MID_MAX)
      : null;
  const sdpMLineIndex =
    typeof candidate.sdpMLineIndex === 'number' &&
    Number.isFinite(candidate.sdpMLineIndex) &&
    candidate.sdpMLineIndex >= 0 &&
    candidate.sdpMLineIndex <= 32
      ? Math.floor(candidate.sdpMLineIndex)
      : null;
  return {
    candidate: trimmed,
    sdpMid,
    sdpMLineIndex,
  };
}
