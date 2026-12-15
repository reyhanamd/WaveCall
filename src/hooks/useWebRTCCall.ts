import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  deleteRoomKeepalive,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  createEndedCallState,
  createInitialCallState,
  evaluateRoomJoinEligibility,
  sanitizeDisplayName,
  validateJoinRequest,
  type CallSessionState,
} from '../utils/callState';
import {
  type AudioOutputDeviceInfo,
  type AudioRouteMode,
} from '../utils/audioOutput';
import {
  DEFAULT_EFFECTS_SETTINGS,
  hasActiveVideoEffects,
  type VideoEffectsSettings,
} from '../utils/filters';
import { generateRoomCode } from '../utils/roomCode';
import {
  createEphemeralParticipantId,
  SIGNALING_LIMITS,
  sanitizeSignalingName,
  validateIceCandidatePayload,
  validateSdpPayload,
} from '../utils/roomSignalingValidation';
import { VideoEffectsProcessor } from '../utils/videoProcessor';
import { getPreferredCameraVideoConstraints } from '../utils/videoLayout';

export { hasActiveVideoEffects };

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface RoomDocumentData {
  status: 'waiting' | 'connecting' | 'connected' | 'ended';
  callerId: string;
  callerName: string;
  callerMuted: boolean;
  callerVideoOff: boolean;
  receiverId?: string;
  receiverName?: string;
  receiverMuted?: boolean;
  receiverVideoOff?: boolean;
  offer?: { type: 'offer'; sdp: string };
  answer?: { type: 'answer'; sdp: string };
  endedBy?: 'caller' | 'receiver';
}

class JoinRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JoinRejectedError';
  }
}

function findSenderByKind(
  pc: RTCPeerConnection,
  kind: 'audio' | 'video',
): RTCRtpSender | undefined {
  const transceiver = pc
    .getTransceivers()
    .find(
      (t) =>
        t.sender.track?.kind === kind || t.receiver.track?.kind === kind,
    );
  return transceiver?.sender ?? pc.getSenders().find((s) => s.track?.kind === kind);
}


export function useWebRTCCall() {
  const [callState, setCallState] = useState<CallSessionState>(() => createInitialCallState());
  const [effects, setEffects] = useState<VideoEffectsSettings>(DEFAULT_EFFECTS_SETTINGS);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [audioRoute, setAudioRoute] = useState<AudioRouteMode>('speaker');
  const [availableAudioOutputs, setAvailableAudioOutputs] = useState<AudioOutputDeviceInfo[]>([]);
  const [localMediaStream, setLocalMediaStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const processorRef = useRef<VideoEffectsProcessor | null>(null);
  if (!processorRef.current && typeof document !== 'undefined') {
    processorRef.current = new VideoEffectsProcessor(DEFAULT_EFFECTS_SETTINGS);
  }
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const rawMediaStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const callStateRef = useRef<CallSessionState>(callState);
  const effectsRef = useRef<VideoEffectsSettings>(effects);
  const isMicMutedRef = useRef(isMicMuted);
  const isCameraOffRef = useRef(isCameraOff);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const participantIdRef = useRef<string>(createEphemeralParticipantId());
  const isSubmittingRef = useRef(false);

  const unsubRoomRef = useRef<Unsubscribe | null>(null);
  const unsubCandidatesRef = useRef<Unsubscribe | null>(null);
  const seenCandidateIdsRef = useRef<Set<string>>(new Set());
  const offerCreatedRef = useRef(false);
  const offerAppliedRef = useRef(false);
  const answerAppliedRef = useRef(false);
  const endedLocallyRef = useRef(false);
  const activeRoomCodeRef = useRef<string | null>(null);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    effectsRef.current = effects;
  }, [effects]);

  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    isCameraOffRef.current = isCameraOff;
  }, [isCameraOff]);

  const refreshAudioOutputs = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d) => ({
          deviceId: d.deviceId,
          label: d.label || 'Audio Output',
        }));
      setAvailableAudioOutputs(outputs);
    } catch {
      // Ignore device enumeration errors
    }
  }, []);

  const syncPeerState = useCallback(
    async (mutedOverride?: boolean, videoOffOverride?: boolean) => {
      const { phase, roomCode, role } = callStateRef.current;
      if (!roomCode || !role) return;
      if (phase !== 'waiting' && phase !== 'connecting' && phase !== 'connected') return;

      const hasCam = Boolean(rawMediaStreamRef.current?.getVideoTracks().length);
      const muted = mutedOverride ?? isMicMutedRef.current;
      const videoOff = (videoOffOverride ?? isCameraOffRef.current) || !hasCam;
      const roomPath = `rooms/${roomCode}`;

      try {
        await updateDoc(
          doc(db, 'rooms', roomCode),
          role === 'caller'
            ? {
                callerMuted: muted,
                callerVideoOff: videoOff,
                updatedAt: serverTimestamp(),
              }
            : {
                receiverMuted: muted,
                receiverVideoOff: videoOff,
                updatedAt: serverTimestamp(),
              },
        );
      } catch (err) {
        if (!endedLocallyRef.current) {
          handleFirestoreError(err, OperationType.UPDATE, roomPath);
        }
      }
    },
    [],
  );

  const acquireCameraAndMic = useCallback(
    async (facingMode: 'user' | 'environment' = 'user') => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera is not supported in this browser.');
        return null;
      }

      try {
        const videoConstraints = getPreferredCameraVideoConstraints(
          facingMode,
          window.innerWidth,
          window.innerHeight,
        );
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: true,
        });

        rawMediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        rawMediaStreamRef.current = stream;
        setLocalMediaStream(stream);
        setCameraError(null);

        if (sourceVideoRef.current) {
          sourceVideoRef.current.srcObject = stream;
          await sourceVideoRef.current.play().catch(() => undefined);
          processorRef.current?.setSourceVideo(sourceVideoRef.current);
          processorRef.current?.renderSingleFrameNow();
        }

        const pc = pcRef.current;
        if (pc) {
          const useProcessed = hasActiveVideoEffects(effectsRef.current);
          const videoTrack = useProcessed
            ? processorRef.current?.getOutputStream(24).getVideoTracks()[0]
            : stream.getVideoTracks()[0];
          const audioTrack = stream.getAudioTracks()[0];

          const videoSender = findSenderByKind(pc, 'video');
          if (videoTrack) {
            videoTrack.enabled = !isCameraOffRef.current;
            if (videoSender) {
              await videoSender.replaceTrack(videoTrack).catch(() => undefined);
            } else {
              pc.addTrack(videoTrack, stream);
            }
          }

          const audioSender = findSenderByKind(pc, 'audio');
          if (audioTrack) {
            audioTrack.enabled = !isMicMutedRef.current;
            if (audioSender) {
              await audioSender.replaceTrack(audioTrack).catch(() => undefined);
            } else {
              pc.addTrack(audioTrack, stream);
            }
          }

          void syncPeerState();
        }

        refreshAudioOutputs();
        return stream;
      } catch {
        setCameraError('Allow camera & microphone access to start video calling.');
        refreshAudioOutputs();
        return null;
      }
    },
    [refreshAudioOutputs, syncPeerState],
  );

  const cleanupSignalingListeners = useCallback(() => {
    unsubRoomRef.current?.();
    unsubRoomRef.current = null;
    unsubCandidatesRef.current?.();
    unsubCandidatesRef.current = null;
    seenCandidateIdsRef.current.clear();
    offerCreatedRef.current = false;
    offerAppliedRef.current = false;
    answerAppliedRef.current = false;
  }, []);

  const cleanupPeerConnection = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    setRemoteStream(null);
  }, []);

  const purgeRoomDocuments = useCallback(async (roomCode: string) => {
    try {
      for (const subcollection of ['callerCandidates', 'receiverCandidates'] as const) {
        while (true) {
          const snap = await getDocs(
            query(collection(db, 'rooms', roomCode, subcollection), limit(100)),
          );
          if (snap.empty) break;
          const batch = writeBatch(db);
          snap.docs.forEach((candidateDoc) => {
            batch.delete(candidateDoc.ref);
          });
          await batch.commit().catch(() => undefined);
          if (snap.size < 100) break;
        }
      }
      await deleteDoc(doc(db, 'rooms', roomCode)).catch(() => undefined);
    } catch {
      // Room may already be deleted by the other peer
    } finally {
      if (activeRoomCodeRef.current === roomCode) {
        activeRoomCodeRef.current = null;
      }
    }
  }, []);

  const wipeLocalSessionData = useCallback(() => {
    setEffects({ ...DEFAULT_EFFECTS_SETTINGS });
    processorRef.current?.clearSessionData();
    setIsMicMuted(false);
    setIsCameraOff(false);
    setAudioRoute('speaker');
    facingModeRef.current = 'user';
    rawMediaStreamRef.current?.getTracks().forEach((t) => {
      t.enabled = true;
    });
    participantIdRef.current = createEphemeralParticipantId();
  }, []);

  // Initialize real camera + audio & VideoEffectsProcessor once
  useEffect(() => {
    const processor =
      processorRef.current ?? new VideoEffectsProcessor(DEFAULT_EFFECTS_SETTINGS);
    processorRef.current = processor;

    const hiddenVideo = document.createElement('video');
    hiddenVideo.muted = true;
    hiddenVideo.playsInline = true;
    hiddenVideo.autoplay = true;
    sourceVideoRef.current = hiddenVideo;

    processor.start();
    acquireCameraAndMic('user');

    const handleDeviceChange = () => {
      refreshAudioOutputs();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    const handleUnload = () => {
      const code = activeRoomCodeRef.current ?? callStateRef.current.roomCode;
      if (code) {
        deleteRoomKeepalive(code);
        void purgeRoomDocuments(code);
      }
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      processor.stop();
      rawMediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      rawMediaStreamRef.current = null;
      cleanupSignalingListeners();
      cleanupPeerConnection();
    };
  }, [acquireCameraAndMic, cleanupPeerConnection, cleanupSignalingListeners, purgeRoomDocuments, refreshAudioOutputs]);

  // Sync effects into processor & swap outgoing WebRTC video track seamlessly
  useEffect(() => {
    processorRef.current?.updateSettings(effects);
    processorRef.current?.renderSingleFrameNow();

    const pc = pcRef.current;
    const rawStream = rawMediaStreamRef.current;
    if (!pc || !rawStream || rawStream.getVideoTracks().length === 0) return;
    const videoSender = findSenderByKind(pc, 'video');
    if (!videoSender) return;

    const useProcessed = hasActiveVideoEffects(effects);
    const targetTrack = useProcessed
      ? processorRef.current?.getOutputStream(24).getVideoTracks()[0]
      : rawStream.getVideoTracks()[0];

    if (targetTrack) {
      targetTrack.enabled = !isCameraOffRef.current;
      if (videoSender.track !== targetTrack) {
        videoSender.replaceTrack(targetTrack).catch(() => undefined);
      }
    }
  }, [effects]);

  useEffect(() => {
    processorRef.current?.setVideoMuted(isCameraOff);
    processorRef.current?.renderSingleFrameNow();
  }, [isCameraOff]);

  // Call duration timer while connected
  useEffect(() => {
    if (callState.phase !== 'connected') return;
    const timer = window.setInterval(() => {
      setCallState((prev) =>
        prev.phase === 'connected'
          ? { ...prev, durationSeconds: prev.durationSeconds + 1 }
          : prev,
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callState.phase]);

  const buildPeerConnection = useCallback(
    (roomCode: string, localCandidatesSubcollection: 'callerCandidates' | 'receiverCandidates') => {
      cleanupPeerConnection();
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      const rawStream = rawMediaStreamRef.current;
      const hasRealVideo = Boolean(rawStream && rawStream.getVideoTracks().length > 0);
      const hasRealAudio = Boolean(rawStream && rawStream.getAudioTracks().length > 0);
      const useProcessed = hasActiveVideoEffects(effectsRef.current);
      const processedStream = processorRef.current?.getOutputStream(24);

      if (hasRealVideo && rawStream) {
        if (!useProcessed) {
          const videoTrack = rawStream.getVideoTracks()[0];
          videoTrack.enabled = !isCameraOffRef.current;
          pc.addTrack(videoTrack, rawStream);
        } else if (processedStream && processedStream.getVideoTracks().length > 0) {
          pc.addTrack(processedStream.getVideoTracks()[0], processedStream);
        }
      } else {
        pc.addTransceiver('video', { direction: 'sendrecv' });
      }

      if (hasRealAudio && rawStream) {
        rawStream.getAudioTracks().forEach((track) => {
          track.enabled = !isMicMutedRef.current;
          pc.addTrack(track, rawStream);
        });
      } else {
        pc.addTransceiver('audio', { direction: 'sendrecv' });
      }

      const incoming = new MediaStream();

      pc.ontrack = (event) => {
        if (event.streams[0]) {
          event.streams[0].getTracks().forEach((t) => {
            if (!incoming.getTracks().some((existing) => existing.id === t.id)) {
              incoming.addTrack(t);
            }
          });
        } else if (!incoming.getTracks().some((existing) => existing.id === event.track.id)) {
          incoming.addTrack(event.track);
        }
        if (incoming.getTracks().length > 0) {
          setRemoteStream(new MediaStream(incoming.getTracks()));
        }
      };

      const candidatesPath = `rooms/${roomCode}/${localCandidatesSubcollection}`;
      pc.onicecandidate = (event) => {
        if (!event.candidate || endedLocallyRef.current) return;
        const validated = validateIceCandidatePayload(event.candidate.toJSON());
        if (!validated) return;
        addDoc(collection(db, 'rooms', roomCode, localCandidatesSubcollection), {
          ...validated,
          createdAt: serverTimestamp(),
        }).catch((err) => {
          if (!endedLocallyRef.current && callStateRef.current.phase !== 'ended') {
            handleFirestoreError(err, OperationType.CREATE, candidatesPath);
          }
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setCallState((prev) =>
            prev.phase === 'connecting' || prev.phase === 'waiting'
              ? { ...prev, phase: 'connected', errorMessage: null }
              : prev,
          );
        } else if (pc.connectionState === 'failed') {
          setCallState((prev) => ({
            ...prev,
            errorMessage: 'Connection lost. Please check your network and try again.',
          }));
        }
      };

      return pc;
    },
    [cleanupPeerConnection],
  );

  const subscribeToRemoteCandidates = useCallback(
    (roomCode: string, remoteSubcollection: 'callerCandidates' | 'receiverCandidates') => {
      unsubCandidatesRef.current?.();
      const candidatesPath = `rooms/${roomCode}/${remoteSubcollection}`;
      const q = query(
        collection(db, 'rooms', roomCode, remoteSubcollection),
        limit(SIGNALING_LIMITS.MAX_CANDIDATES_QUERY),
      );
      unsubCandidatesRef.current = onSnapshot(
        q,
        async (snapshot) => {
          for (const change of snapshot.docChanges()) {
            if (change.type !== 'added') continue;
            if (seenCandidateIdsRef.current.has(change.doc.id)) continue;
            seenCandidateIdsRef.current.add(change.doc.id);

            const raw = change.doc.data() as {
              candidate?: string;
              sdpMid?: string | null;
              sdpMLineIndex?: number | null;
            };
            if (!raw.candidate) continue;

            const candidateInit: RTCIceCandidateInit = {
              candidate: raw.candidate,
              sdpMid: raw.sdpMid ?? undefined,
              sdpMLineIndex: raw.sdpMLineIndex ?? undefined,
            };

            const pc = pcRef.current;
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(candidateInit)).catch(() => undefined);
            } else {
              pendingIceRef.current.push(candidateInit);
            }
          }
        },
        (error) => {
          if (!endedLocallyRef.current) {
            handleFirestoreError(error, OperationType.LIST, candidatesPath);
          }
        },
      );
    },
    [],
  );

  const setLocalName = useCallback((name: string) => {
    setCallState((prev) => ({ ...prev, localName: name, errorMessage: null }));
  }, []);

  const clearError = useCallback(() => {
    setCallState((prev) => ({ ...prev, errorMessage: null }));
  }, []);

  const createRoom = useCallback(
    async (displayName: string) => {
      if (isSubmittingRef.current) return;
      isSubmittingRef.current = true;
      setIsSubmitting(true);

      try {
        if (!rawMediaStreamRef.current) {
          await acquireCameraAndMic(facingModeRef.current);
        }

        cleanupSignalingListeners();
        cleanupPeerConnection();
        endedLocallyRef.current = false;

        const cleanName = sanitizeSignalingName(displayName, 'Caller');
        const hasCam = Boolean(rawMediaStreamRef.current?.getVideoTracks().length);

        let roomCode = generateRoomCode();
        for (let attempt = 0; attempt < 6; attempt += 1) {
          try {
            const existingSnap = await getDoc(doc(db, 'rooms', roomCode));
            if (!existingSnap.exists()) break;
            roomCode = generateRoomCode();
          } catch (err) {
            handleFirestoreError(err, OperationType.GET, `rooms/${roomCode}`);
          }
        }

        const roomPath = `rooms/${roomCode}`;
        const roomRef = doc(db, 'rooms', roomCode);

        try {
          await setDoc(roomRef, {
            status: 'waiting',
            callerId: participantIdRef.current,
            callerName: cleanName,
            callerMuted: isMicMutedRef.current,
            callerVideoOff: isCameraOffRef.current || !hasCam,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, roomPath);
        }

        activeRoomCodeRef.current = roomCode;
        setCallState((prev) => ({
          ...prev,
          phase: 'waiting',
          role: 'caller',
          roomCode,
          localName: displayName.trim(),
          durationSeconds: 0,
          errorMessage: null,
        }));

        unsubRoomRef.current = onSnapshot(
          roomRef,
          async (snap) => {
            if (!snap.exists()) {
              if (!endedLocallyRef.current && callStateRef.current.phase !== 'lobby') {
                cleanupSignalingListeners();
                cleanupPeerConnection();
                wipeLocalSessionData();
                activeRoomCodeRef.current = null;
                setCallState(createEndedCallState('The other person ended the call.'));
              }
              return;
            }

            const data = snap.data() as RoomDocumentData;

            if (data.status === 'ended') {
              if (!endedLocallyRef.current) {
                cleanupSignalingListeners();
                cleanupPeerConnection();
                wipeLocalSessionData();
                setCallState(createEndedCallState('The other person ended the call.'));
                void purgeRoomDocuments(roomCode);
              }
              return;
            }

            setCallState((prev) => ({
              ...prev,
              remoteName: data.receiverName || prev.remoteName,
              remoteMuted: Boolean(data.receiverMuted),
              remoteVideoOff: Boolean(data.receiverVideoOff),
            }));

            // Receiver joined -> create WebRTC offer & listen to receiver ICE candidates
            if (data.status === 'connecting' && !offerCreatedRef.current) {
              offerCreatedRef.current = true;
              setCallState((prev) => ({
                ...prev,
                phase: 'connecting',
                remoteName: data.receiverName || 'Receiver',
                errorMessage: null,
              }));

              const pc = buildPeerConnection(roomCode, 'callerCandidates');
              subscribeToRemoteCandidates(roomCode, 'receiverCandidates');

              try {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                const validatedOffer = validateSdpPayload(pc.localDescription ?? offer, 'offer');
                if (validatedOffer) {
                  await updateDoc(roomRef, {
                    offer: validatedOffer,
                    updatedAt: serverTimestamp(),
                  });
                }
              } catch (err) {
                if (!endedLocallyRef.current) {
                  handleFirestoreError(err, OperationType.UPDATE, roomPath);
                }
              }
            }

            // Receiver posted answer -> complete WebRTC handshake
            if (data.answer && !answerAppliedRef.current && pcRef.current) {
              answerAppliedRef.current = true;
              try {
                await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.answer));
                for (const candidate of pendingIceRef.current) {
                  await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
                }
                pendingIceRef.current = [];
                setCallState((prev) => ({ ...prev, phase: 'connected', errorMessage: null }));
              } catch {
                // Ignore transient negotiation race errors
              }
            }
          },
          (error) => {
            if (!endedLocallyRef.current) {
              handleFirestoreError(error, OperationType.GET, roomPath);
            }
          },
        );
      } finally {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [
      acquireCameraAndMic,
      buildPeerConnection,
      cleanupPeerConnection,
      cleanupSignalingListeners,
      purgeRoomDocuments,
      subscribeToRemoteCandidates,
      wipeLocalSessionData,
    ],
  );

  const joinRoom = useCallback(
    async (rawCode: string, displayName: string) => {
      if (isSubmittingRef.current) return;

      const check = validateJoinRequest(rawCode);
      if (!check.valid) {
        setCallState((prev) => ({ ...prev, errorMessage: check.error }));
        return;
      }

      isSubmittingRef.current = true;
      setIsSubmitting(true);

      try {
        if (!rawMediaStreamRef.current) {
          await acquireCameraAndMic(facingModeRef.current);
        }

        cleanupSignalingListeners();
        cleanupPeerConnection();
        endedLocallyRef.current = false;

        const roomCode = check.normalizedCode;
        const roomPath = `rooms/${roomCode}`;
        const roomRef = doc(db, 'rooms', roomCode);
        const cleanName = sanitizeSignalingName(displayName, 'Receiver');
        const hasCam = Boolean(rawMediaStreamRef.current?.getVideoTracks().length);
        const myId = participantIdRef.current;

        let initialData: RoomDocumentData;
        try {
          initialData = await runTransaction(db, async (tx) => {
            const snap = await tx.get(roomRef);
            const data = snap.exists() ? (snap.data() as RoomDocumentData) : null;
            const eligibility = evaluateRoomJoinEligibility(data, myId);
            if (!eligibility.allowed) {
              throw new JoinRejectedError(eligibility.error);
            }

            tx.update(roomRef, {
              status: 'connecting',
              receiverId: myId,
              receiverName: cleanName,
              receiverMuted: isMicMutedRef.current,
              receiverVideoOff: isCameraOffRef.current || !hasCam,
              updatedAt: serverTimestamp(),
            });

            return data as RoomDocumentData;
          });
        } catch (err) {
          if (err instanceof JoinRejectedError) {
            setCallState((prev) => ({ ...prev, errorMessage: err.message }));
            return;
          }

          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code)
              : '';
          if (code === 'permission-denied' || code === 'failed-precondition' || code === 'aborted') {
            try {
              const latestSnap = await getDoc(roomRef);
              const eligibility = evaluateRoomJoinEligibility(
                latestSnap.exists() ? (latestSnap.data() as RoomDocumentData) : null,
                myId,
              );
              setCallState((prev) => ({
                ...prev,
                errorMessage: eligibility.allowed
                  ? 'This call is full. Only 2 people can join a video call.'
                  : eligibility.error,
              }));
              return;
            } catch {
              setCallState((prev) => ({
                ...prev,
                errorMessage: 'This call is full. Only 2 people can join a video call.',
              }));
              return;
            }
          }

          handleFirestoreError(err, OperationType.UPDATE, roomPath);
        }

        activeRoomCodeRef.current = roomCode;
        setCallState((prev) => ({
          ...prev,
          phase: 'connecting',
          role: 'receiver',
          roomCode,
          localName: displayName.trim(),
          remoteName: initialData.callerName || 'Caller',
          remoteMuted: Boolean(initialData.callerMuted),
          remoteVideoOff: Boolean(initialData.callerVideoOff),
          durationSeconds: 0,
          errorMessage: null,
        }));

        const pc = buildPeerConnection(roomCode, 'receiverCandidates');
        subscribeToRemoteCandidates(roomCode, 'callerCandidates');

        unsubRoomRef.current = onSnapshot(
          roomRef,
          async (snap) => {
            if (!snap.exists()) {
              if (!endedLocallyRef.current && callStateRef.current.phase !== 'lobby') {
                cleanupSignalingListeners();
                cleanupPeerConnection();
                wipeLocalSessionData();
                activeRoomCodeRef.current = null;
                setCallState(createEndedCallState('The other person ended the call.'));
              }
              return;
            }

            const data = snap.data() as RoomDocumentData;

            if (data.receiverId && data.receiverId !== myId) {
              cleanupSignalingListeners();
              cleanupPeerConnection();
              wipeLocalSessionData();
              activeRoomCodeRef.current = null;
              setCallState({
                ...createInitialCallState(''),
                errorMessage: 'This call is full. Only 2 people can join a video call.',
              });
              return;
            }

            if (data.status === 'ended') {
              if (!endedLocallyRef.current) {
                cleanupSignalingListeners();
                cleanupPeerConnection();
                wipeLocalSessionData();
                setCallState(createEndedCallState('The other person ended the call.'));
                void purgeRoomDocuments(roomCode);
              }
              return;
            }

            setCallState((prev) => ({
              ...prev,
              remoteName: data.callerName || prev.remoteName,
              remoteMuted: Boolean(data.callerMuted),
              remoteVideoOff: Boolean(data.callerVideoOff),
            }));

            if (data.offer && !offerAppliedRef.current) {
              offerAppliedRef.current = true;
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
                for (const candidate of pendingIceRef.current) {
                  await pc.addIceCandidate(new RTCIceCandidate(candidate));
                }
                pendingIceRef.current = [];

                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                const validatedAnswer = validateSdpPayload(pc.localDescription ?? answer, 'answer');
                if (validatedAnswer) {
                  await updateDoc(roomRef, {
                    status: 'connected',
                    answer: validatedAnswer,
                    updatedAt: serverTimestamp(),
                  });
                }
                setCallState((prev) => ({ ...prev, phase: 'connected', errorMessage: null }));
              } catch (err) {
                if (!endedLocallyRef.current) {
                  handleFirestoreError(err, OperationType.UPDATE, roomPath);
                }
              }
            }
          },
          (error) => {
            if (!endedLocallyRef.current) {
              handleFirestoreError(error, OperationType.GET, roomPath);
            }
          },
        );
      } finally {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [
      acquireCameraAndMic,
      buildPeerConnection,
      cleanupPeerConnection,
      cleanupSignalingListeners,
      purgeRoomDocuments,
      subscribeToRemoteCandidates,
      wipeLocalSessionData,
    ],
  );

  const endCall = useCallback(() => {
    const prevPhase = callStateRef.current.phase;
    const code = activeRoomCodeRef.current ?? callStateRef.current.roomCode;
    const role = callStateRef.current.role ?? 'caller';

    endedLocallyRef.current = true;
    cleanupSignalingListeners();
    cleanupPeerConnection();
    wipeLocalSessionData();

    setCallState(
      createEndedCallState(
        prevPhase === 'waiting' ? 'Call cancelled before anyone joined.' : null,
      ),
    );

    if (code) {
      if (prevPhase === 'waiting') {
        void purgeRoomDocuments(code);
      } else {
        void updateDoc(doc(db, 'rooms', code), {
          status: 'ended',
          endedBy: role,
          updatedAt: serverTimestamp(),
        })
          .catch(() => undefined)
          .finally(() => {
            void purgeRoomDocuments(code);
          });
      }
    }
  }, [
    cleanupPeerConnection,
    cleanupSignalingListeners,
    purgeRoomDocuments,
    wipeLocalSessionData,
  ]);

  const leaveCallToLobby = useCallback(() => {
    const prevPhase = callStateRef.current.phase;
    const code = activeRoomCodeRef.current ?? callStateRef.current.roomCode;
    const role = callStateRef.current.role ?? 'caller';

    endedLocallyRef.current = true;
    cleanupSignalingListeners();
    cleanupPeerConnection();
    wipeLocalSessionData();

    setCallState(createInitialCallState(''));

    if (code) {
      if (prevPhase === 'waiting') {
        void purgeRoomDocuments(code);
      } else if (prevPhase === 'connecting' || prevPhase === 'connected') {
        void updateDoc(doc(db, 'rooms', code), {
          status: 'ended',
          endedBy: role,
          updatedAt: serverTimestamp(),
        })
          .catch(() => undefined)
          .finally(() => {
            void purgeRoomDocuments(code);
          });
      }
    }
  }, [
    cleanupPeerConnection,
    cleanupSignalingListeners,
    purgeRoomDocuments,
    wipeLocalSessionData,
  ]);

  const returnToLobby = useCallback(() => {
    const code = activeRoomCodeRef.current ?? callStateRef.current.roomCode;
    cleanupSignalingListeners();
    cleanupPeerConnection();
    wipeLocalSessionData();
    endedLocallyRef.current = false;
    setCallState(createInitialCallState(''));
    if (code) {
      void purgeRoomDocuments(code);
    }
  }, [
    cleanupPeerConnection,
    cleanupSignalingListeners,
    purgeRoomDocuments,
    wipeLocalSessionData,
  ]);

  const toggleMic = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      rawMediaStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      void syncPeerState(next, isCameraOffRef.current);
      return next;
    });
  }, [syncPeerState]);

  const toggleCamera = useCallback(() => {
    setIsCameraOff((prev) => {
      const next = !prev;
      rawMediaStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = !next;
      });
      void syncPeerState(isMicMutedRef.current, next);
      return next;
    });
  }, [syncPeerState]);

  const toggleFaceFlip = useCallback(() => {
    setEffects((prev) => ({
      ...prev,
      isMirrored: !prev.isMirrored,
      isFaceFlipped: !prev.isFaceFlipped,
    }));
  }, []);

  const flipCamera = useCallback(async () => {
    const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';
    facingModeRef.current = nextFacing;
    const prevEffects = effectsRef.current;
    const nextEffects: VideoEffectsSettings = {
      ...prevEffects,
      isMirrored:
        nextFacing === 'user'
          ? !prevEffects.isFaceFlipped
          : prevEffects.isFaceFlipped,
    };
    setEffects(nextEffects);

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const videoConstraints = getPreferredCameraVideoConstraints(
          nextFacing,
          window.innerWidth,
          window.innerHeight,
        );
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
        const oldVideoTracks = rawMediaStreamRef.current?.getVideoTracks() ?? [];
        const newTrack = newStream.getVideoTracks()[0];
        if (newTrack && rawMediaStreamRef.current) {
          oldVideoTracks.forEach((t) => {
            t.stop();
            rawMediaStreamRef.current?.removeTrack(t);
          });
          newTrack.enabled = !isCameraOffRef.current;
          rawMediaStreamRef.current.addTrack(newTrack);
          setLocalMediaStream(new MediaStream(rawMediaStreamRef.current.getTracks()));
          if (sourceVideoRef.current) {
            sourceVideoRef.current.srcObject = rawMediaStreamRef.current;
            await sourceVideoRef.current.play().catch(() => undefined);
            processorRef.current?.renderSingleFrameNow();
          }
          if (!hasActiveVideoEffects(nextEffects) && pcRef.current) {
            const videoSender = findSenderByKind(pcRef.current, 'video');
            videoSender?.replaceTrack(newTrack).catch(() => undefined);
          }
        }
      } catch {
        // Single camera device; mirror orientation still applies
      }
    }
  }, []);

  // Keep sanitizeDisplayName referenced if needed by callers
  void sanitizeDisplayName;

  return {
    callState,
    isSubmitting,
    effects,
    setEffects,
    isMicMuted,
    isCameraOff,
    audioRoute,
    setAudioRoute,
    availableAudioOutputs,
    refreshAudioOutputs,
    localMediaStream,
    cameraError,
    retryCamera: () => acquireCameraAndMic(facingModeRef.current),
    remoteStream,
    processorRef,
    setLocalName,
    clearError,
    createRoom,
    joinRoom,
    endCall,
    leaveCallToLobby,
    returnToLobby,
    toggleMic,
    toggleCamera,
    toggleFaceFlip,
    flipCamera,
  };
}
