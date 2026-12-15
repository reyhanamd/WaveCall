import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  formatRoomCode,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from './roomCode';

test('generateRoomCode produces 6 unambiguous uppercase alphanumeric characters', () => {
  const code = generateRoomCode();
  assert.equal(code.length, ROOM_CODE_LENGTH);
  for (const ch of code) {
    assert.ok(ROOM_CODE_ALPHABET.includes(ch), `Unexpected char ${ch}`);
  }
  assert.ok(!/[O0I1]/.test(code));
});

test('normalizeRoomCode strips dashes/spaces and uppercases input', () => {
  assert.equal(normalizeRoomCode(' ab-c 234 '), 'ABC234');
  assert.equal(normalizeRoomCode('k7m9p2extra'), 'K7M9P2');
});

test('formatRoomCode inserts a space after first 3 chars', () => {
  assert.equal(formatRoomCode('abc234'), 'ABC 234');
  assert.equal(formatRoomCode('ab'), 'AB');
});

test('isValidRoomCode validates length and unambiguous alphabet', () => {
  assert.equal(isValidRoomCode('A7K 9M2'), true);
  assert.equal(isValidRoomCode('A7K9M'), false);
  assert.equal(isValidRoomCode('A7O9M2'), false); // O excluded
  assert.equal(isValidRoomCode('A719M2'), false); // 1 excluded
});
