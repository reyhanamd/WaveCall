import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialCallState,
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
