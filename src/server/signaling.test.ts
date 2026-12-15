import test from 'node:test';
import assert from 'node:assert/strict';
import { EphemeralRoomRegistry, type PeerSocket } from './signaling';

class MockSocket implements PeerSocket {
  messages: Array<Record<string, unknown>> = [];
  send(data: string): void {
    this.messages.push(JSON.parse(data) as Record<string, unknown>);
  }
}

test('caller creates room, receiver joins, signals relay, and disconnect purges room completely', () => {
  const registry = new EphemeralRoomRegistry();
  const caller = new MockSocket();
  const receiver = new MockSocket();

  registry.handleMessage(caller, JSON.stringify({ type: 'create-room', displayName: 'Maya' }));
  assert.equal(registry.activeRoomCount, 1);
  assert.equal(caller.messages[0].type, 'room-created');
  const roomCode = caller.messages[0].roomCode as string;
  assert.equal(registry.hasRoom(roomCode), true);

  registry.handleMessage(
    receiver,
    JSON.stringify({ type: 'join-room', roomCode, displayName: 'Liam' }),
  );
  assert.equal(receiver.messages[0].type, 'room-joined');
  assert.equal(receiver.messages[0].peerName, 'Maya');
  assert.equal(caller.messages[1].type, 'peer-joined');
  assert.equal(caller.messages[1].peerName, 'Liam');

  registry.handleMessage(
    caller,
    JSON.stringify({
      type: 'signal',
      roomCode,
      payload: { kind: 'offer', sdp: { type: 'offer', sdp: 'v=0...' } },
    }),
  );
  assert.equal(receiver.messages[1].type, 'signal');

  registry.handleMessage(
    receiver,
    JSON.stringify({ type: 'reaction', roomCode, emoji: '❤️' }),
  );
  assert.equal(caller.messages[2].type, 'reaction');
  assert.equal(caller.messages[2].emoji, '❤️');

  // Leaving destroys room completely (no records retained)
  registry.removeSocket(caller);
  assert.equal(receiver.messages[2].type, 'peer-left');
  assert.equal(registry.activeRoomCount, 0);
  assert.equal(registry.hasRoom(roomCode), false);
});

test('joining non-existent or full room returns clear error', () => {
  const registry = new EphemeralRoomRegistry();
  const caller = new MockSocket();
  const receiver1 = new MockSocket();
  const receiver2 = new MockSocket();

  registry.handleMessage(
    receiver1,
    JSON.stringify({ type: 'join-room', roomCode: 'ZZZZZZ', displayName: 'Liam' }),
  );
  assert.equal(receiver1.messages[0].type, 'error');

  registry.handleMessage(caller, JSON.stringify({ type: 'create-room', displayName: 'Maya' }));
  const roomCode = caller.messages[0].roomCode as string;

  registry.handleMessage(
    receiver1,
    JSON.stringify({ type: 'join-room', roomCode, displayName: 'Liam' }),
  );
  registry.handleMessage(
    receiver2,
    JSON.stringify({ type: 'join-room', roomCode, displayName: 'Noah' }),
  );
  assert.equal(receiver2.messages[0].type, 'error');
});
