import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ROOM_ID_PATTERN,
  SIGNALING_LIMITS,
  createEphemeralParticipantId,
  isValidParticipantId,
  sanitizeSignalingName,
  validateIceCandidatePayload,
  validateSdpPayload,
} from './src/utils/roomSignalingValidation';

test('firestore.rules enforces default deny, no list on rooms, and strict 2-person limits', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /allow list: if false;/);
  assert.match(rules, /desc\.sdp\.size\(\) <= 16384/);
  assert.match(rules, /data\.candidate\.size\(\) <= 1024/);
  assert.match(rules, /name\.size\(\) <= 24/);
  assert.match(rules, /existing\(\)\.status != 'ended'/);
  assert.match(rules, /!\('receiverId' in existing\(\)\)/);
  assert.match(rules, /incoming\(\)\.callerId == existing\(\)\.callerId/);
  assert.match(rules, /incoming\(\)\.receiverId != existing\(\)\.callerId/);
});

test('roomSignalingValidation blocks oversized or malformed Dirty Dozen payloads', () => {
  assert.equal(ROOM_ID_PATTERN.test('M54B8M'), true);
  assert.equal(ROOM_ID_PATTERN.test('../etc/passwd'), false);
  assert.equal(ROOM_ID_PATTERN.test('01OI'), false);
  assert.equal(isValidParticipantId(createEphemeralParticipantId()), true);
  assert.equal(isValidParticipantId('short'), false);
  assert.equal(isValidParticipantId('bad/id!'), false);

  assert.equal(sanitizeSignalingName('   ', 'Caller'), 'Caller');
  assert.equal(sanitizeSignalingName('A'.repeat(100), 'Caller').length, SIGNALING_LIMITS.DISPLAY_NAME_MAX);

  assert.equal(validateSdpPayload({ type: 'answer', sdp: 'v=0' }, 'offer'), null);
  assert.equal(validateSdpPayload({ type: 'offer', sdp: '' }, 'offer'), null);
  assert.equal(
    validateSdpPayload({ type: 'offer', sdp: 'x'.repeat(20000) }, 'offer')?.sdp.length,
    SIGNALING_LIMITS.SDP_MAX,
  );

  assert.equal(validateIceCandidatePayload({ candidate: '' }), null);
  assert.equal(validateIceCandidatePayload({ candidate: 'c'.repeat(2000) }), null);
  assert.deepEqual(
    validateIceCandidatePayload({ candidate: 'candidate:1 1 udp 2122 127.0.0.1 9999 typ host', sdpMid: '0', sdpMLineIndex: 0 }),
    {
      candidate: 'candidate:1 1 udp 2122 127.0.0.1 9999 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    },
  );
});

