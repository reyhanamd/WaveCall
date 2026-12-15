import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestoreRoomRestUrl,
  createEndedCallState,
  createInitialCallState,
  evaluateRoomJoinEligibility,
  formatCallDuration,
  parseServerMessage,
  sanitizeDisplayName,
  validateJoinRequest,
} from './callState';

test('createInitialCallState initializes ephemeral lobby state', () => {
  const state = createInitialCallState('  Alex  ');
  assert.equal(state.phase, 'lobby');
  assert.equal(state.role, null);
  assert.equal(state.roomCode, null);
  assert.equal(state.localName, 'Alex');
  assert.equal(state.durationSeconds, 0);
});

test('createEndedCallState permanently wipes all participant names, room code, role, and duration', () => {
  const ended = createEndedCallState('The other person ended the call.');
  assert.equal(ended.phase, 'ended');
  assert.equal(ended.role, null);
  assert.equal(ended.roomCode, null);
  assert.equal(ended.localName, '');
  assert.equal(ended.remoteName, '');
  assert.equal(ended.remoteMuted, false);
  assert.equal(ended.remoteVideoOff, false);
  assert.equal(ended.durationSeconds, 0);
  assert.equal(ended.errorMessage, 'The other person ended the call.');

  const url = buildFirestoreRoomRestUrl('proj-1', 'db-1', 'M54B8M', 'key-1');
  assert.equal(
    url,
    'https://firestore.googleapis.com/v1/projects/proj-1/databases/db-1/documents/rooms/M54B8M?key=key-1',
  );
});

test('formatCallDuration formats seconds as MM:SS and HH:MM:SS', () => {
  assert.equal(formatCallDuration(0), '00:00');
  assert.equal(formatCallDuration(65), '01:05');
  assert.equal(formatCallDuration(3661), '01:01:01');
});

test('validateJoinRequest validates and normalizes room codes', () => {
  const empty = validateJoinRequest('   ');
  assert.equal(empty.valid, false);
  assert.ok(empty.error);

  const invalid = validateJoinRequest('ABC');
  assert.equal(invalid.valid, false);

  const valid = validateJoinRequest('a7k-9m2');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalizedCode, 'A7K9M2');
  assert.equal(valid.error, null);
});

test('parseServerMessage and sanitizeDisplayName handle malformed input safely', () => {
  assert.equal(parseServerMessage('not-json'), null);
  assert.equal(parseServerMessage('{"foo":1}'), null);
  const valid = parseServerMessage('{"type":"room-created","roomCode":"A7K9M2"}');
  assert.deepEqual(valid, { type: 'room-created', roomCode: 'A7K9M2' });
  assert.equal(sanitizeDisplayName('   ', 'Guest'), 'Guest');
  assert.equal(sanitizeDisplayName('  Mia   Chen  ', 'Guest'), 'Mia Chen');
});

test('evaluateRoomJoinEligibility strictly caps calls at 2 participants', () => {
  assert.equal(evaluateRoomJoinEligibility(null, 'p_user2_abc').allowed, false);
  assert.equal(
    evaluateRoomJoinEligibility({ status: 'ended', callerId: 'p_caller_1' }, 'p_user2_abc').allowed,
    false,
  );
  const selfCheck = evaluateRoomJoinEligibility(
    { status: 'waiting', callerId: 'p_caller_1' },
    'p_caller_1',
  );
  assert.equal(selfCheck.allowed, false);
  if (!selfCheck.allowed) assert.equal(selfCheck.reason, 'already-in-call');
  assert.deepEqual(
    evaluateRoomJoinEligibility({ status: 'waiting', callerId: 'p_caller_1' }, 'p_user2_abc'),
    { allowed: true },
  );

  // 3rd person trying to join connecting/connected/claimed room must be rejected as full
  const connectingCheck = evaluateRoomJoinEligibility(
    { status: 'connecting', callerId: 'p_caller_1', receiverId: 'p_user2_abc', receiverName: 'Liam' },
    'p_user3_xyz',
  );
  assert.equal(connectingCheck.allowed, false);
  if (!connectingCheck.allowed) assert.equal(connectingCheck.reason, 'full');

  const connectedCheck = evaluateRoomJoinEligibility(
    { status: 'connected', callerId: 'p_caller_1', receiverId: 'p_user2_abc' },
    'p_user3_xyz',
  );
  assert.equal(connectedCheck.allowed, false);
  if (!connectedCheck.allowed) assert.equal(connectedCheck.reason, 'full');

  const claimedWaitingCheck = evaluateRoomJoinEligibility(
    { status: 'waiting', callerId: 'p_caller_1', receiverId: 'p_user2_abc' },
    'p_user3_xyz',
  );
  assert.equal(claimedWaitingCheck.allowed, false);
});

