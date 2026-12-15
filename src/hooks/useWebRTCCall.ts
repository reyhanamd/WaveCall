import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createInitialCallState,
  parseServerMessage,
  sanitizeDisplayName,
  validateJoinRequest,
  type CallSessionState,
  type ClientToServerMessage,
} from '../utils/callState';
import {
  type AudioOutputDeviceInfo,
  type AudioRouteMode,
} from '../utils/audioOutput';
import { DEFAULT_EFFECTS_SETTINGS, type VideoEffectsSettings } from '../utils/filters';
import { VideoEffectsProcessor } from '../utils/videoProcessor';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function hasActiveVideoEffects(effects: VideoEffectsSettings): boolean {
  return (
    effects.filterId !== 'normal' ||
    effects.backgroundId !== 'none' ||
    effects.arOverlayId !== 'none' ||
    effects.beautyLevel > 0 ||
    effects.ringLightLevel !== 0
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
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const callStateRef = useRef<CallSessionState>(callState);
  const effectsRef = useRef<VideoEffectsSettings>(effects);
  const isMicMutedRef = useRef(isMicMuted);
  const isCameraOffRef = useRef(isCameraOff);
  const facingModeRef = useRef<'user' | 'environment'>('user');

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
    (mutedOverride?: boolean, videoOffOverride?: boolean) => {
      const code = callStateRef.current.roomCode;
      if (!code || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      const hasCam = Boolean(rawMediaStreamRef.current?.getVideoTracks().length);
      wsRef.current.send(
        JSON.stringify({
          type: 'peer-state',
          roomCode: code,
          isMuted: mutedOverride ?? isMicMutedRef.current,
          isVideoOff: (videoOffOverride ?? isCameraOffRef.current) || !hasCam,
          displayName: sanitizeDisplayName(
            callStateRef.current.localName,
            callStateRef.current.role === 'receiver' ? 'Receiver' : 'Caller',
          ),
        }),
      );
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

        // If a call is already active, swap the newly granted real tracks into the peer connection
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

          syncPeerState();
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

    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      processor.stop();
      rawMediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      rawMediaStreamRef.current = null;
      pcRef.current?.close();
      wsRef.current?.close();
    };
  }, [acquireCameraAndMic, refreshAudioOutputs]);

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

  const sendWs = useCallback((msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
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

  const buildPeerConnection = useCallback(
    (roomCode: string) => {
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

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'signal',
            roomCode,
            payload: {
              kind: 'ice-candidate',
              candidate: event.candidate.toJSON(),
            },
          });
        }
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
    [cleanupPeerConnection, sendWs],
  );

  const ensureWebSocket = useCallback((): Promise<WebSocket> => {
    const existing = wsRef.current;
    if (existing && existing.readyState === WebSocket.OPEN) {
      return Promise.resolve(existing);
    }
    if (existing) {
      existing.close();
    }

    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;
      let keepAliveId: number | null = null;

      const timeoutId = window.setTimeout(() => {
        reject(new Error('Connection timed out.'));
      }, 6000);

      ws.onopen = () => {
        window.clearTimeout(timeoutId);
        keepAliveId = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20_000);
        resolve(ws);
      };

      ws.onerror = () => {
        window.clearTimeout(timeoutId);
        reject(new Error('Unable to reach call server.'));
      };

      ws.onmessage = async (event) => {
        const msg = parseServerMessage(String(event.data));
        if (!msg) return;

        switch (msg.type) {
          case 'pong':
            break;

          case 'room-created': {
            setCallState((prev) => ({
              ...prev,
              phase: 'waiting',
              role: 'caller',
              roomCode: msg.roomCode,
              durationSeconds: 0,
              errorMessage: null,
            }));
            break;
          }

          case 'room-joined': {
            setCallState((prev) => ({
              ...prev,
              phase: 'connecting',
              role: 'receiver',
              roomCode: msg.roomCode,
              remoteName: msg.peerName,
              durationSeconds: 0,
              errorMessage: null,
            }));
            buildPeerConnection(msg.roomCode);
            sendWs({
              type: 'peer-state',
              roomCode: msg.roomCode,
              isMuted: isMicMutedRef.current,
              isVideoOff:
                isCameraOffRef.current ||
                !(rawMediaStreamRef.current && rawMediaStreamRef.current.getVideoTracks().length > 0),
              displayName: sanitizeDisplayName(callStateRef.current.localName, 'Receiver'),
            });
            break;
          }

          case 'peer-joined': {
            setCallState((prev) => ({
              ...prev,
              phase: 'connecting',
              remoteName: msg.peerName,
              errorMessage: null,
            }));
            const pc = buildPeerConnection(msg.roomCode);
            sendWs({
              type: 'peer-state',
              roomCode: msg.roomCode,
              isMuted: isMicMutedRef.current,
              isVideoOff:
                isCameraOffRef.current ||
                !(rawMediaStreamRef.current && rawMediaStreamRef.current.getVideoTracks().length > 0),
              displayName: sanitizeDisplayName(callStateRef.current.localName, 'Caller'),
            });
            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              sendWs({
                type: 'signal',
                roomCode: msg.roomCode,
                payload: { kind: 'offer', sdp: pc.localDescription ?? offer },
              });
            } catch {
              setCallState((prev) => ({
                ...prev,
                errorMessage: 'Failed to start WebRTC video connection.',
              }));
            }
            break;
          }

          case 'signal': {
            const code = callStateRef.current.roomCode;
            if (!code) return;
            const pc = pcRef.current ?? buildPeerConnection(code);
            const { payload } = msg;

            try {
              if (payload.kind === 'offer' && payload.sdp) {
                await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
                for (const candidate of pendingIceRef.current) {
                  await pc.addIceCandidate(new RTCIceCandidate(candidate));
                }
                pendingIceRef.current = [];
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                sendWs({
                  type: 'signal',
                  roomCode: code,
                  payload: { kind: 'answer', sdp: pc.localDescription ?? answer },
                });
                setCallState((prev) => ({ ...prev, phase: 'connected' }));
              } else if (payload.kind === 'answer' && payload.sdp) {
                await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
                for (const candidate of pendingIceRef.current) {
                  await pc.addIceCandidate(new RTCIceCandidate(candidate));
                }
                pendingIceRef.current = [];
                setCallState((prev) => ({ ...prev, phase: 'connected' }));
              } else if (payload.kind === 'ice-candidate' && payload.candidate) {
                if (pc.remoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
                } else {
                  pendingIceRef.current.push(payload.candidate);
                }
              }
            } catch {
              // Ignore transient negotiation race errors
            }
            break;
          }

          case 'peer-state': {
            setCallState((prev) => ({
              ...prev,
              remoteMuted: msg.isMuted,
              remoteVideoOff: msg.isVideoOff,
              remoteName: msg.displayName || prev.remoteName,
            }));
            break;
          }

          case 'peer-left': {
            cleanupPeerConnection();
            setCallState((prev) => ({
              ...prev,
              phase: 'ended',
              errorMessage: msg.reason,
            }));
            break;
          }

          case 'error': {
            setCallState((prev) => ({
              ...prev,
              errorMessage: msg.message,
            }));
            break;
          }
        }
      };

      ws.onclose = () => {
        if (keepAliveId !== null) {
          window.clearInterval(keepAliveId);
          keepAliveId = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
          if (callStateRef.current.phase === 'waiting') {
            setCallState((prev) =>
              prev.phase === 'waiting'
                ? {
                    ...prev,
                    phase: 'ended',
                    errorMessage: 'Connection closed before the other person joined.',
                  }
                : prev,
            );
          }
        }
      };
    });
  }, [buildPeerConnection, cleanupPeerConnection, sendWs]);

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
      const cleanName = sanitizeDisplayName(displayName, 'Caller');
      setCallState((prev) => ({
        ...prev,
        localName: cleanName,
        errorMessage: null,
      }));
      try {
        const ws = await ensureWebSocket();
        ws.send(JSON.stringify({ type: 'create-room', displayName: cleanName }));
      } catch (err) {
        setCallState((prev) => ({
          ...prev,
          errorMessage: err instanceof Error ? err.message : 'Unable to create call room.',
        }));
      }
    },
    [acquireCameraAndMic, ensureWebSocket],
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
      const cleanName = sanitizeDisplayName(displayName, 'Receiver');
      setCallState((prev) => ({
        ...prev,
        localName: cleanName,
        errorMessage: null,
      }));
      try {
        const ws = await ensureWebSocket();
        ws.send(
          JSON.stringify({
            type: 'join-room',
            roomCode: check.normalizedCode,
            displayName: cleanName,
          }),
        );
      } catch (err) {
        setCallState((prev) => ({
          ...prev,
          errorMessage: err instanceof Error ? err.message : 'Unable to join call room.',
        }));
      }
    },
    [acquireCameraAndMic, ensureWebSocket],
  );

  const endCall = useCallback(() => {
    const prevPhase = callStateRef.current.phase;
    const code = callStateRef.current.roomCode;
    if (code) {
      sendWs({ type: 'leave-room', roomCode: code });
    }
    cleanupPeerConnection();
    wsRef.current?.close();
    wsRef.current = null;
    setCallState((prev) => ({
      ...prev,
      phase: 'ended',
      errorMessage:
        prevPhase === 'waiting' ? 'Call cancelled before anyone joined.' : null,
    }));
  }, [cleanupPeerConnection, sendWs]);

  const returnToLobby = useCallback(() => {
    cleanupPeerConnection();
    setCallState((prev) => createInitialCallState(prev.localName));
  }, [cleanupPeerConnection]);

  const toggleMic = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      rawMediaStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      const code = callStateRef.current.roomCode;
      const hasCam = Boolean(rawMediaStreamRef.current?.getVideoTracks().length);
      if (code) {
        sendWs({
          type: 'peer-state',
          roomCode: code,
          isMuted: next,
          isVideoOff: isCameraOffRef.current || !hasCam,
          displayName: sanitizeDisplayName(callStateRef.current.localName, 'User'),
        });
      }
      return next;
    });
  }, [sendWs]);

  const toggleCamera = useCallback(() => {
    setIsCameraOff((prev) => {
      const next = !prev;
      rawMediaStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = !next;
      });
      const code = callStateRef.current.roomCode;
      const hasCam = Boolean(rawMediaStreamRef.current?.getVideoTracks().length);
      if (code) {
        sendWs({
          type: 'peer-state',
          roomCode: code,
          isMuted: isMicMutedRef.current,
          isVideoOff: next || !hasCam,
          displayName: sanitizeDisplayName(callStateRef.current.localName, 'User'),
        });
      }
      return next;
    });
  }, [sendWs]);

  const flipCamera = useCallback(async () => {
    setEffects((prev) => ({ ...prev, isMirrored: !prev.isMirrored }));
    if (navigator.mediaDevices?.getUserMedia) {
      facingModeRef.current = facingModeRef.current === 'user' ? 'environment' : 'user';
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facingModeRef.current },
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
        // Single camera device; mirror flip still applies
      }
    }
  }, []);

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
    flipCamera,
  };
}
