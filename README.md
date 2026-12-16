# WaveCall — Ephemeral Instagram-Style 1-on-1 Video Calling

**WaveCall** is a lightweight, serverless, privacy-first **1-on-1 WebRTC video calling** web application inspired by Instagram Video Call. It connects **strictly 2 people** per room using a short 6-character code, streams live video and audio directly **peer-to-peer (P2P)**, includes real-time filters and AI background segmentation, and **permanently deletes all room data, signaling records, and on-page session state** the moment a call ends.

---

## Table of Contents

1. [App Screens](#app-screens)
2. [Key Features](#key-features)
3. [How It Works (Architecture & Call Flow)](#how-it-works-architecture--call-flow)
4. [Zero-Trace Privacy & Permanent Deletion](#zero-trace-privacy--permanent-deletion)
5. [Firestore Data Model & Security Rules](#firestore-data-model--security-rules)
6. [Free Usage Limits & Capacity](#free-usage-limits--capacity)
7. [Tech Stack](#tech-stack)
8. [Project Structure](#project-structure)
9. [Local Setup, Testing & Verification](#local-setup-testing--verification)
10. [Deploying Serverlessly on Vercel](#deploying-serverlessly-on-vercel)

---

## App Screens

### 1. Lobby — Create Call & Live Studio Preview (`/` )
Users preview their live camera feed, test mic/camera/mirror toggles, and apply Instagram filters, AI virtual backgrounds, or Touch-up & AR overlays before starting a call.

![Lobby Create Call Screen](docs/screenshots/lobby-create-desktop.png)

### 2. Lobby — Join Call (`/join` or `/?code=XXXXXX`)
Receivers enter the 6-character code (or open an invite link with `?code=...`) and optionally enter a display name (`Optional (e.g. Reyhan)`).

![Lobby Join Call Screen](docs/screenshots/lobby-join-desktop.png)

### 3. Active Call — Desktop 50/50 Split Screen (`/call`)
Instagram-style 2-half split view: one half displays the receiver and the other half displays the caller, with top header controls and a bottom action dock that auto-hide after **2.5 seconds** of inactivity.

![Desktop 50/50 Split Call Screen](docs/screenshots/call-split-desktop.png)

### 4. Active Call — Mobile Portrait Split Screen (`/call`)
On phones and narrow screens, the layout automatically stacks into equal **top/bottom 50% halves**, scales down buttons cleanly to prevent horizontal overflow, and preserves natural portrait camera aspect ratios without zooming or cropping faces.

<p align="center">
  <img src="docs/screenshots/call-split-mobile.png" alt="Mobile Portrait Split Call Screen" width="320" />
</p>

### 5. Call Ended — Zero-Data Confirmation (`/ended`)
Once a call is cut or cancelled, all Firestore signaling documents and all page-level data (names, room code, duration, uploaded background photos, and URL query strings) are wiped clean.

![Call Ended Screen](docs/screenshots/call-ended-desktop.png)

---

## Key Features

### Calling & Room Security
- **Strictly 2-Person Calls**: Enforced atomically in both client code (`runTransaction` + `evaluateRoomJoinEligibility`) and Firestore Security Rules (`!('receiverId' in existing())`, `callerId` & `receiverId` immutability, and terminal lock once `status == 'ended'`). A 3rd participant attempting to join is immediately rejected.
- **6-Character Unambiguous Room Codes**: Generated from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (excluding lookalikes `0`, `O`, `1`, `I`) and formatted cleanly in the call header (`XXX XXX`) with one-tap copy.
- **Direct Peer-to-Peer Media**: Video and audio flow directly between browsers over WebRTC (`RTCPeerConnection`) using Google STUN servers (`stun.l.google.com:19302`, `stun1.l.google.com:19302`).

### Instagram-Style Call Stage & Mobile UX
- **50/50 Split Screen by Default**: Top/bottom halves on mobile (`grid-rows-2`), side-by-side halves on desktop/tablet (`md:grid-cols-2`).
- **Switchable Floating PiP Mode**: Users can switch between 50/50 Split Screen and Picture-in-Picture (PiP), where the `"You"` preview box can be dragged anywhere on screen (`clampPipPosition`) or tapped to swap main/mini video feeds.
- **2.5-Second Auto-Hide Controls**: When the screen is untouched for `2500ms` (with no drawer open), all buttons, header chips, and corner labels smoothly fade out (`opacity-0 pointer-events-none`). Tapping anywhere wakes the controls safely without triggering hidden buttons.
- **Cross-Device Responsive Video Framing**:
  - `getPreferredCameraVideoConstraints` requests portrait (`720x1280`) on portrait phones and landscape (`1280x720`) on desktop/landscape screens.
  - `computeMatchedCanvasSize` dynamically matches processed canvas resolution to the live camera aspect ratio.
  - `useResponsiveVideoFit` (`ResizeObserver` + `getVideoFitMode`) switches automatically between `object-contain` and `object-cover` so mobile portrait feeds never appear zoomed-in or cropped on desktop screens.
- **Phone Back-Button Navigation**: Syncs `Filters`, `Audio Output`, `Join Call`, `Call`, and `Call Ended` states with `window.history.pushState` / `popstate` so pressing the phone Back button steps back cleanly instead of exiting the app, and redirects unavailable URLs back to `/`.

### Real-Time Camera, Audio & AI Effects (`VideoEffectsProcessor`)
- **Left-to-Right Orientation Sync**: Toggling left-to-right face flip (`isMirrored` / `isFaceFlipped`) routes through the processed 24fps canvas stream so the receiver sees the exact same orientation as your preview.
- **Front / Rear Camera Switching**: `flipCamera` switches between `user` and `environment` camera facing modes on mobile devices.
- **12 Instagram-Inspired Filters**: `Normal`, `Clarendon`, `Juno`, `Lark`, `Gingham`, `Valencia`, `Moon`, `Nashville`, `Lo-Fi`, `Aden`, `Tokyo`, `Cinema`.
- **AI Person Segmentation & Virtual Backgrounds**: Powered locally in-browser via `@mediapipe/tasks-vision` (`ImageSegmenter` + `/mediapipe/selfie_segmenter.tflite` + WASM) with temporal mask smoothing and edge feathering (`buildFeatheredAlphaMask`):
  - **Blur**: `Soft Blur` (`10px`), `Deep Blur` (`22px`)
  - **Studios**: `Studio Noir`, `Sunset Loft`, `Ocean Breeze`, `Neon Dusk`, `Warm Studio`
  - **Custom Photo**: Upload an image from your device (stays strictly in browser memory during the call and is wiped on call end)
- **Touch-Up & AR Overlays**:
  - `Touch-up Glow` (`0%` to `100%`) with soft-focus bloom pass
  - `Ring Light` brightness slider (`-30%` to `+40%`)
  - 6 AR Overlays: `Clean`, `Vignette`, `35mm Film`, `Instant` (Polaroid frame), `Hearts`, `Sparkles`
- **Audio Output Routing**: Switch between `Normal Call`, `Speaker`, and `Bluetooth` output modes (`setSinkId` + volume profile with live `devicechange` enumeration).

---

## How It Works (Architecture & Call Flow)

WaveCall is a **100% serverless React + Vite SPA** that uses **Cloud Firestore** purely for ephemeral WebRTC signaling (SDP offers/answers and ICE candidates):

```text
+------------------+          Firestore (Signaling Only)          +------------------+
|  Caller Browser  |                                              | Receiver Browser |
|  (WebRTC + AI    |  1. Create rooms/{CODE} (status: waiting)    |  (WebRTC + AI    |
|   Video Canvas)  | -------------------------------------------> |   Video Canvas)  |
+--------+---------+                                              +--------+---------+
         |                                                                 |
         |  2. Receiver atomically claims slot via runTransaction          |
         |     (status: connecting, receiverId set — max 2 peers)          |
         | <-------------------------------------------------------------- |
         |                                                                 |
         |  3. Exchange SDP Offer/Answer + Trickle ICE Candidates          |
         | <=============================================================> |
         |                                                                 |
         |  4. Direct P2P Encrypted Video & Audio Stream (No DB traffic)   |
         | <=============================================================> |
         |                                                                 |
         |  5. Call Ends -> Delete candidates + room doc + wipe page state |
         +-----------------------------------------------------------------+
```

---

## Zero-Trace Privacy & Permanent Deletion

WaveCall is built around an **ephemeral-only lifecycle**—no accounts, no recordings, no call history, and no `localStorage`/`sessionStorage` persistence:

1. **Immediate Database Purge (`purgeRoomDocuments`)**:
   - When either peer clicks **Cut**, navigates back out of a call, or the room ends, WaveCall immediately deletes all documents in `rooms/{roomCode}/callerCandidates` and `rooms/{roomCode}/receiverCandidates` in Firestore batches (`writeBatch`), followed by deleting `rooms/{roomCode}`.
2. **Tab-Close Safeguard (`deleteRoomKeepalive`)**:
   - Listening to `pagehide` and `beforeunload`, WaveCall sends an unauthenticated `keepalive: true` Firestore REST `DELETE` request alongside `purgeRoomDocuments` so abrupt browser closes also remove the room document.
3. **Complete Page & Memory Erasure**:
   - `createEndedCallState` clears `roomCode`, `localName`, `remoteName`, `role`, and `durationSeconds`.
   - `wipeLocalSessionData` resets all filters, backgrounds, AR overlays, mute/camera states, audio route, regenerates the ephemeral `participantId`, and calls `VideoEffectsProcessor.clearSessionData()` to clear any uploaded custom background image, segmentation masks, and canvas buffers.
   - `App.tsx` clears any `?code=` query string from the URL, `history.state`, and `LobbyView` inputs.

---

## Firestore Data Model & Security Rules

Defined in `firebase-blueprint.json` and enforced in `firestore.rules` (audited with `@firebase/eslint-plugin-security-rules` and tested in `firestore.rules.test.ts`):

| Collection Path | Purpose | Key Rules |
| --- | --- | --- |
| `/rooms/{roomId}` | Signaling state (`status`, `callerId`, `callerName`, `receiverId`, `receiverName`, `offer`, `answer`, `endedBy`, timestamps) | `allow list: if false` (no room scraping); `create` requires `status == 'waiting'`; `update` enforces single receiver claim (`!('receiverId' in existing())`), immutable `callerId`/`receiverId`/`createdAt`, server `request.time`, size bounds, and terminal lock when `status == 'ended'`; `allow delete: if isValidRoomId(roomId)`. |
| `/rooms/{roomId}/callerCandidates/{candidateId}` | Caller WebRTC ICE candidates | Validates parent room exists and is active (`waiting`/`connecting`/`connected`); candidate string `<= 1024` bytes; `update: if false`; `delete` allowed for cleanup. |
| `/rooms/{roomId}/receiverCandidates/{candidateId}` | Receiver WebRTC ICE candidates | Validates parent room exists, has `receiverId`, and status is `connecting`/`connected`; `update: if false`; `delete` allowed for cleanup. |
| `/test/connection` | Read-only SDK connectivity check | `allow get: if true`; writes/lists denied. |

---

## Free Usage Limits & Capacity

| Question | Limit / Capacity | Why |
| --- | --- | --- |
| **People per call** | **Strictly 2 people** (1 Caller + 1 Receiver) | Enforced by Firestore transaction + security rules (`receiverId` single-claim lock). Multiple separate 2-person pairs can call simultaneously using different room codes. |
| **Call duration** | **Unlimited time** once connected | Audio and video stream directly browser-to-browser via WebRTC P2P using free Google STUN servers, consuming zero database quota while talking. |
| **Free calls per day** | **~500 to 800 free calls/day** | Firestore Enterprise free tier provides **40,000 write/delete units** and **50,000 read/real-time update units per day** (resetting midnight Pacific). Each full call consumes roughly 45–80 write/delete and read units during setup and cleanup. |

> **Network Note**: Most home Wi‑Fi and mobile networks connect directly via free STUN. Strict corporate firewalls or double-symmetric NATs may require configuring an external TURN relay server in `RTC_CONFIG` (`src/hooks/useWebRTCCall.ts`).

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, `lucide-react`
- **Database / Signaling**: Firebase SDK v13 (Cloud Firestore Enterprise Edition)
- **Real-Time AI Video Processing**: `@mediapipe/tasks-vision` v1.4 (`selfie_segmenter.tflite` + WASM) + HTML5 Canvas 2D (`24fps`)
- **Media Transport**: Browser WebRTC (`RTCPeerConnection`, `MediaStream`, `captureStream`, `setSinkId`)
- **Testing & Quality**: Node native test runner (`node:test` + `tsx`), TypeScript (`tsc --noEmit`), ESLint + `@firebase/eslint-plugin-security-rules`
- **Hosting**: Vercel Static SPA (`vercel.json` rewrites)

---

## Project Structure

```text
.
├── docs/
│   └── screenshots/              # Rendered app screenshots used in README
├── public/
│   ├── favicon.svg               # App icon
│   └── mediapipe/                # Local MediaPipe WASM & selfie_segmenter.tflite assets
├── src/
│   ├── components/
│   │   ├── CallEndedView.tsx     # Zero-data post-call confirmation screen
│   │   ├── CallStage.tsx         # 50/50 split screen, draggable PiP, 2.5s auto-hide controls, audio sheet
│   │   ├── EffectsDrawer.tsx     # Filters, AI backgrounds, photo upload, touch-up & AR UI
│   │   ├── ErrorBoundary.tsx     # Graceful fallback UI
│   │   ├── LobbyView.tsx         # Create/Join tabs, live preview, optional names & room code input
│   │   ├── LocalVideoView.tsx    # Responsive native/processed local video renderer
│   │   ├── ProcessedVideoCanvas.tsx
│   │   └── WaveCallLogo.tsx
│   ├── hooks/
│   │   ├── useResponsiveVideoFit.ts  # ResizeObserver cover/contain aspect matcher
│   │   └── useWebRTCCall.ts          # Full WebRTC + Firestore signaling + immediate cleanup lifecycle
│   ├── utils/
│   │   ├── audioOutput.ts            # Normal / Speaker / Bluetooth sink routing
│   │   ├── callState.ts              # Ephemeral state factories, join eligibility & duration formatting
│   │   ├── controlsVisibility.ts     # 2500ms inactivity auto-hide controller
│   │   ├── filters.ts                # 12 Instagram filters, backgrounds, AR presets & effect flags
│   │   ├── navigation.ts             # Phone Back-button routing & unavailable URL home fallback
│   │   ├── pipPosition.ts            # Draggable PiP bounds clamping
│   │   ├── roomCode.ts               # 6-char room code generation, normalization & formatting
│   │   ├── roomSignalingValidation.ts # SDP/ICE/name sanitization & limits
│   │   ├── segmentationMask.ts       # Temporal alpha smoothing & edge feathering
│   │   ├── videoLayout.ts            # Portrait/landscape camera constraints & fit calculation
│   │   └── videoProcessor.ts         # 24fps Canvas + MediaPipe segmentation pipeline
│   ├── App.tsx
│   ├── firebase.ts                   # Firestore init, error handler & keepalive REST delete
│   └── main.tsx
├── firebase-applet-config.json       # Firebase client config (projectId, firestoreDatabaseId, apiKey)
├── firebase-blueprint.json           # Firestore entity schema blueprint
├── firestore.rules                   # Hardened Firestore security rules
├── firestore.rules.test.ts           # Security & Dirty Dozen payload tests
├── security_spec.md                  # Security invariants & test specification
├── vercel.json                       # Vercel Vite SPA rewrite configuration
└── package.json
```

---

## Local Setup, Testing & Verification

### 1. Install Dependencies
```bash
npm install
```

### 2. Run Development Server
```bash
npm run dev
```
The app runs at `http://localhost:3000`.

### 3. Run Unit & Security Tests
```bash
npx --yes tsx --test \
  src/utils/controlsVisibility.test.ts \
  src/utils/callState.test.ts \
  src/utils/navigation.test.ts \
  src/utils/videoLayout.test.ts \
  src/utils/filters.test.ts \
  src/utils/segmentationMask.test.ts \
  src/utils/pipPosition.test.ts \
  src/utils/audioOutput.test.ts \
  src/utils/roomCode.test.ts \
  firestore.rules.test.ts
```

### 4. Type-Check, Lint Rules & Production Build
```bash
npm run lint
npx eslint firestore.rules
npm run build
```

---

## Deploying Serverlessly on Vercel

WaveCall requires **no Node/Express backend** in production—all signaling runs serverless through Cloud Firestore and static files build to `dist/`.

1. Push the repository to GitHub/GitLab/Bitbucket.
2. Import the repository into **Vercel** (`vercel.json` is already configured with `vite`, `npm run build`, `dist`, and SPA rewrites `/(.*) -> /index.html`).
3. Ensure `firebase-applet-config.json` points to your Firebase project and Firestore database ID, and deploy `firestore.rules` to Firebase (`firebase deploy --only firestore:rules` or via AI Studio Firebase deployment).
4. Deploy on Vercel—HTTPS is provisioned automatically (required by browsers for `getUserMedia` camera/microphone access on phones and desktops).
