# WaveCall Firestore Security Specification

## 1. Data Invariants
1. **No Room Listing / Scraping**: Collection-level `list` queries on `/rooms` are unconditionally denied (`allow list: if false`). Only a peer holding the exact 6-character capability code (`^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$`) can `get` or `update` that room.
2. **Strict Schema & Key Allowlisting**: Every `create` and `update` on `/rooms/{roomId}` and ICE candidate subcollections rejects shadow/unknown fields (`keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`).
3. **Immutable Creation & Server Timestamps**: `createdAt` must equal `request.time` on creation and never mutate on update (`incoming().createdAt == existing().createdAt`). `updatedAt` must equal `request.time`.
4. **Finite State Machine + Terminal Lock**: Room status transitions strictly follow `waiting -> connecting -> connected -> ended`. Once `status == 'ended'`, no further updates are permitted.
5. **Master Gate on Subcollections**: ICE candidates under `/rooms/{roomId}/callerCandidates` and `/rooms/{roomId}/receiverCandidates` cannot be created or read unless the parent `/rooms/{roomId}` exists and is not `ended`.
6. **Zero Saved Records**: Calling `endCall` deletes ICE candidate subcollections and the `/rooms/{roomId}` document so no call history or records persist.
7. **Strict 2-Person Slot Locking**: Each room holds at most one immutable `callerId` (set at creation) and one immutable `receiverId` (claimed once via atomic transaction while `status == 'waiting'`), rejecting any third participant from joining or overwriting `receiverId`.

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Shadow/Ghost Field on Room Create**: `{ status: 'waiting', callerName: 'Maya', callerMuted: false, callerVideoOff: false, isAdmin: true, ... }` -> Rejected (`hasOnly` check).
2. **Invalid Room ID Poisoning**: `/rooms/../../etc/passwd` or 1KB ID -> Rejected (`isValidRoomId` regex).
3. **List Scrape Attempt on `/rooms`**: `getDocs(collection(db, 'rooms'))` -> Rejected (`allow list: if false`).
4. **Client-Forged Timestamp**: `createdAt: new Date(0)` -> Rejected (`incoming().createdAt == request.time`).
5. **State Shortcutting**: Joining an already `connected` or `ended` room (`existing().status != 'waiting'`) -> Rejected.
6. **Update After Call Ended**: Updating offer/answer/mute when `existing().status == 'ended'` -> Rejected (Terminal State Locking).
7. **Caller Name Overflow**: `callerName` > 24 chars -> Rejected (`size() <= 24`).
8. **SDP Payload Exhaustion**: `offer.sdp` > 16384 chars -> Rejected (`sdp.size() <= 16384`).
9. **Wrong Offer/Answer Type**: `offer: { type: 'answer', sdp: '...' }` -> Rejected (`offer.type == 'offer'`).
10. **Mutating `createdAt` on Update**: Updating `createdAt` during mute toggle -> Rejected (`incoming().createdAt == existing().createdAt`).
11. **Orphaned ICE Candidate**: Writing to `/rooms/NOPE99/callerCandidates/c1` when parent room doesn't exist -> Rejected (`exists(...)` Master Gate).
12. **ICE Candidate Overflow / Ghost Field**: `{ candidate: 'a'.repeat(2000), extra: 1 }` -> Rejected (`hasOnly` & `size() <= 1024`).
