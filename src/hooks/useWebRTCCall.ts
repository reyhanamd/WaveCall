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
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  createInitialCallState,
  sanitizeDisplayName,
  validateJoinRequest,
  type CallSessionState,
} from '../utils/callState';
import {
  type AudioOutputDeviceInfo,
  type AudioRouteMode,
} from '../utils/audioOutput';
import { DEFAULT_EFFECTS_SETTINGS, type VideoEffectsSettings } from '../utils/filters';
import { generateRoomCode } from '../utils/roomCode';
import {
  SIGNALING_LIMITS,
  sanitizeSignalingName,
  validateIceCandidatePayload,
  validateSdpPayload,
} from '../utils/roomSignalingValidation';
import { VideoEffectsProcessor } from '../utils/videoProcessor';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface RoomDocumentData {
  status: 'waiting' | 'connecting' | 'connected' | 'ended';
  callerName: string;
  callerMuted: boolean;
  callerVideoOff: boolean;
  receiverName?: string;
  receiverMuted?: boolean;
  receiverVideoOff?: boolean;
  offer?: { type: 'offer'; sdp: string };
  answer?: { type: 'answer'; sdp: string };
  endedBy?: 'caller' | 'receiver';
}

export function hasActiveVideoEffects(effects: VideoEffectsSettings): boolean {
  return (
    effects.filterId !== 'normal' ||
    effects.backgroundId !== 'none' ||
    effects.arOverlayId !== 'none' ||
    effects.beautyLevel > 0 ||
    effects.ringLightLevel !== 0 ||
    effects.isFaceFlipped
  );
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

  const unsubRoomRef = useRef<Unsubscribe | null>(null);
  const unsubCandidatesRef = useRef<Unsubscribe | null>(null);
  const seenCandidateIdsRef = useRef<Set<string>>(new Set());
  const offerCreatedRef = useRef(false);
  const offerAppliedRef = useRef(false);
  const answerAppliedRef = useRef(false);
  const endedLocallyRef = useRef(false);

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
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode },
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
        }

        const pc = pcRef.current;
        if (pc) {
          const useProcessed = hasActiveVideoEffects(effectsRef.current);
          const videoTrack = useProcessed
            ? processorRef.current?.getOutputStream(24).getVideoTracks()[0]
            : stream.getVideoTracks()[0];
          const audioTrack = stream.getAudioTracks()[0];

          const transceivers = pc.getTransceivers();
          const videoTransceiver = transceivers.find(
            (t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video',
          );
          if (videoTrack) {
            videoTrack.enabled = !isCameraOffRef.current;
            if (videoTransceiver) {
              await videoTransceiver.sender.replaceTrack(videoTrack).catch(() => undefined);
            } else {
              pc.addTrack(videoTrack, stream);
            }
          }

          const audioTransceiver = transceivers.find(
            (t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio',
          );
          if (audioTrack) {
            audioTrack.enabled = !isMicMutedRef.current;
            if (audioTransceiver) {
              await audioTransceiver.sender.replaceTrack(audioTrack).catch(() => undefined);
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
      const [callerCands, receiverCands] = await Promise.all([
        getDocs(query(collection(db, 'rooms', roomCode, 'callerCandidates'), limit(100))),
        getDocs(query(collection(db, 'rooms', roomCode, 'receiverCandidates'), limit(100))),
      ]);
      await Promise.all([
        ...callerCands.docs.map((d) => deleteDoc(d.ref).catch(() => undefined)),
        ...receiverCands.docs.map((d) => deleteDoc(d.ref).catch(() => undefined)),
      ]);
      await deleteDoc(doc(db, 'rooms', roomCode)).catch(() => undefined);
    } catch {
      // Room may already be deleted by the other peer
    }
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

    const handlePageHide = () => {
      const code = callStateRef.current.roomCode;
      if (code && !endedLocallyRef.current) {
        void purgeRoomDocuments(code);
      }
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('pagehide', handlePageHide);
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
    const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (!videoSender) return;

    const useProcessed = hasActiveVideoEffects(effects);
    const targetTrack = useProcessed
      ? processorRef.current?.getOutputStream(24).getVideoTracks()[0]
      : rawStream.getVideoTracks()[0];

    if (targetTrack && videoSender.track !== targetTrack) {
      videoSender.replaceTrack(targetTrack).catch(() => undefined);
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
          callerName: cleanName,
          callerMuted: isMicMutedRef.current,
          callerVideoOff: isCameraOffRef.current || !hasCam,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, roomPath);
      }

      setCallState((prev) => ({
        ...prev,
        phase: 'waiting',
        role: 'caller',
        roomCode,
        localName: cleanName,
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
              setCallState((prev) => ({
                ...prev,
                phase: 'ended',
                errorMessage: 'The other person ended the call.',
              }));
            }
            return;
          }

          const data = snap.data() as RoomDocumentData;

          if (data.status === 'ended') {
            if (!endedLocallyRef.current) {
              cleanupSignalingListeners();
              cleanupPeerConnection();
              setCallState((prev) => ({
                ...prev,
                phase: 'ended',
                errorMessage: 'The other person ended the call.',
              }));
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
    },
    [
      acquireCameraAndMic,
      buildPeerConnection,
      cleanupPeerConnection,
      cleanupSignalingListeners,
      purgeRoomDocuments,
      subscribeToRemoteCandidates,
    ],
  );

  const joinRoom = useCallback(
    async (rawCode: string, displayName: string) => {
      const check = validateJoinRequest(rawCode);
      if (!check.valid) {
        setCallState((prev) => ({ ...prev, errorMessage: check.error }));
        return;
      }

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

      let roomSnap;
      try {
        roomSnap = await getDoc(roomRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, roomPath);
      }

      if (!roomSnap.exists()) {
        setCallState((prev) => ({
          ...prev,
          errorMessage: 'Room not found or call has already ended.',
        }));
        return;
      }

      const initialData = roomSnap.data() as RoomDocumentData;
      if (initialData.status === 'ended') {
        setCallState((prev) => ({
          ...prev,
          errorMessage: 'Room not found or call has already ended.',
        }));
        return;
      }
      if (initialData.status !== 'waiting') {
        setCallState((prev) => ({
          ...prev,
          errorMessage: 'This call already has two participants.',
        }));
        return;
      }

      setCallState((prev) => ({
        ...prev,
        phase: 'connecting',
        role: 'receiver',
        roomCode,
        localName: cleanName,
        remoteName: initialData.callerName || 'Caller',
        remoteMuted: Boolean(initialData.callerMuted),
        remoteVideoOff: Boolean(initialData.callerVideoOff),
        durationSeconds: 0,
        errorMessage: null,
      }));

      const pc = buildPeerConnection(roomCode, 'receiverCandidates');
      subscribeToRemoteCandidates(roomCode, 'callerCandidates');

      try {
        await updateDoc(roomRef, {
          status: 'connecting',
          receiverName: cleanName,
          receiverMuted: isMicMutedRef.current,
          receiverVideoOff: isCameraOffRef.current || !hasCam,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        cleanupSignalingListeners();
        cleanupPeerConnection();
        handleFirestoreError(err, OperationType.UPDATE, roomPath);
      }

      unsubRoomRef.current = onSnapshot(
        roomRef,
        async (snap) => {
          if (!snap.exists()) {
            if (!endedLocallyRef.current && callStateRef.current.phase !== 'lobby') {
              cleanupSignalingListeners();
              cleanupPeerConnection();
              setCallState((prev) => ({
                ...prev,
                phase: 'ended',
                errorMessage: 'The other person ended the call.',
              }));
            }
            return;
          }

          const data = snap.data() as RoomDocumentData;

          if (data.status === 'ended') {
            if (!endedLocallyRef.current) {
              cleanupSignalingListeners();
              cleanupPeerConnection();
              setCallState((prev) => ({
                ...prev,
                phase: 'ended',
                errorMessage: 'The other person ended the call.',
              }));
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
    },
    [
      acquireCameraAndMic,
      buildPeerConnection,
      cleanupPeerConnection,
      cleanupSignalingListeners,
      purgeRoomDocuments,
      subscribeToRemoteCandidates,
    ],
  );

  const endCall = useCallback(() => {
    const prevPhase = callStateRef.current.phase;
    const code = callStateRef.current.roomCode;
    const role = callStateRef.current.role ?? 'caller';

    endedLocallyRef.current = true;
    cleanupSignalingListeners();
    cleanupPeerConnection();

    setCallState((prev) => ({
      ...prev,
      phase: 'ended',
      errorMessage:
        prevPhase === 'waiting' ? 'Call cancelled before anyone joined.' : null,
    }));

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
            window.setTimeout(() => {
              void purgeRoomDocuments(code);
            }, 600);
          });
      }
    }
  }, [cleanupPeerConnection, cleanupSignalingListeners, purgeRoomDocuments]);

  const returnToLobby = useCallback(() => {
    cleanupSignalingListeners();
    cleanupPeerConnection();
    endedLocallyRef.current = false;
    setCallState((prev) => createInitialCallState(prev.localName));
  }, [cleanupPeerConnection, cleanupSignalingListeners]);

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
    setEffects((prev) => ({
      ...prev,
      isMirrored: nextFacing === 'user' ? !prev.isFaceFlipped : prev.isFaceFlipped,
    }));

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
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
          }
          if (!hasActiveVideoEffects(effectsRef.current) && pcRef.current) {
            const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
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
    returnToLobby,
    toggleMic,
    toggleCamera,
    toggleFaceFlip,
    flipCamera,
  };
}
