import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  Bluetooth,
  Check,
  Columns2,
  Copy,
  FlipHorizontal2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  Sparkles,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { formatCallDuration, type CallSessionState } from '../utils/callState';
import {
  AUDIO_ROUTE_OPTIONS,
  getBluetoothStatusLabel,
  getVolumeForAudioMode,
  pickSinkIdForMode,
  type AudioOutputDeviceInfo,
  type AudioRouteMode,
} from '../utils/audioOutput';
import { formatRoomCode } from '../utils/roomCode';
import {
  clampPipPosition,
  getInitialPipPosition,
  type PipPoint,
} from '../utils/pipPosition';
import type { VideoEffectsSettings } from '../utils/filters';
import type { VideoEffectsProcessor } from '../utils/videoProcessor';
import { useResponsiveVideoFit } from '../hooks/useResponsiveVideoFit';
import { LocalVideoView } from './LocalVideoView';
import { EffectsDrawer } from './EffectsDrawer';

interface CallStageProps {
  callState: CallSessionState;
  remoteStream: MediaStream | null;
  localMediaStream: MediaStream | null;
  cameraError: string | null;
  onRetryCamera: () => void;
  effects: VideoEffectsSettings;
  onEffectsChange: (updater: (prev: VideoEffectsSettings) => VideoEffectsSettings) => void;
  isMicMuted: boolean;
  isCameraOff: boolean;
  audioRoute: AudioRouteMode;
  availableAudioOutputs: AudioOutputDeviceInfo[];
  onAudioRouteChange: (mode: AudioRouteMode) => void;
  onRefreshAudioOutputs: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleFaceFlip: () => void;
  onFlipCamera: () => void;
  onEndCall: () => void;
  processorRef: RefObject<VideoEffectsProcessor | null>;
  showEffects?: boolean;
  onShowEffectsChange?: (open: boolean) => void;
  showAudioSheet?: boolean;
  onShowAudioSheetChange?: (open: boolean) => void;
}

export function CallStage({
  callState,
  remoteStream,
  localMediaStream,
  cameraError,
  onRetryCamera,
  effects,
  onEffectsChange,
  isMicMuted,
  isCameraOff,
  audioRoute,
  availableAudioOutputs,
  onAudioRouteChange,
  onRefreshAudioOutputs,
  onToggleMic,
  onToggleCamera,
  onToggleFaceFlip,
  onFlipCamera,
  onEndCall,
  processorRef,
  showEffects: controlledShowEffects,
  onShowEffectsChange,
  showAudioSheet: controlledShowAudioSheet,
  onShowAudioSheetChange,
}: CallStageProps) {
  const [layoutMode, setLayoutMode] = useState<'pip' | 'split'>('pip');
  const [isSwapped, setIsSwapped] = useState(false);
  const [internalShowEffects, setInternalShowEffects] = useState(false);
  const [internalShowAudioSheet, setInternalShowAudioSheet] = useState(false);
  const showEffects = controlledShowEffects ?? internalShowEffects;
  const showAudioSheet = controlledShowAudioSheet ?? internalShowAudioSheet;

  const setEffectsOpen = (open: boolean) => {
    setInternalShowEffects(open);
    onShowEffectsChange?.(open);
  };

  const setAudioSheetOpen = (open: boolean) => {
    setInternalShowAudioSheet(open);
    onShowAudioSheetChange?.(open);
  };
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pipPos, setPipPos] = useState<PipPoint | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const remoteContainerRef = useRef<HTMLDivElement | null>(null);
  const pipRef = useRef<HTMLButtonElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    didDrag: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const { fitMode: remoteFitMode, isPortraitMedia: isRemotePortrait } =
    useResponsiveVideoFit(remoteContainerRef, remoteVideoRef, [
      remoteStream,
      layoutMode,
      isSwapped,
      callState.phase,
    ]);

  const localTrackSettings = localMediaStream?.getVideoTracks()[0]?.getSettings();
  const isLocalPortrait = Boolean(
    localTrackSettings?.height &&
      localTrackSettings?.width &&
      localTrackSettings.height > localTrackSettings.width,
  );
  const pipIsPortrait = isSwapped
    ? isRemotePortrait
    : isLocalPortrait || (typeof window !== 'undefined' && window.innerHeight > window.innerWidth);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el || !remoteStream) return;
    el.srcObject = remoteStream;
    el.volume = getVolumeForAudioMode(audioRoute);
    el.play().catch(() => {
      el.muted = true;
      el.play().catch(() => undefined);
    });
  }, [remoteStream, layoutMode, isSwapped, callState.phase, audioRoute]);

  // Initialize and keep draggable preview box within screen bounds on resize
  useEffect(() => {
    if (callState.phase === 'waiting' || layoutMode !== 'pip') return;

    const updateBounds = () => {
      const stage = stageRef.current;
      const pip = pipRef.current;
      if (!stage || !pip) return;
      const stageRect = stage.getBoundingClientRect();
      const pipRect = pip.getBoundingClientRect();
      if (stageRect.width === 0 || pipRect.width === 0) return;

      setPipPos((prev) =>
        prev
          ? clampPipPosition(prev, stageRect, pipRect)
          : getInitialPipPosition(stageRect, pipRect),
      );
    };

    updateBounds();
    const observer =
      typeof ResizeObserver !== 'undefined' && stageRef.current
        ? new ResizeObserver(updateBounds)
        : null;
    if (observer && stageRef.current) {
      observer.observe(stageRef.current);
    }
    window.addEventListener('resize', updateBounds);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateBounds);
    };
  }, [callState.phase, layoutMode, pipIsPortrait]);

  const handlePipPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const stage = stageRef.current;
    const pip = pipRef.current;
    if (!stage || !pip) return;
    const stageRect = stage.getBoundingClientRect();
    const pipRect = pip.getBoundingClientRect();
    const currentPos =
      pipPos ?? getInitialPipPosition(stageRect, pipRect);

    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: currentPos.x,
      originY: currentPos.y,
      didDrag: false,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePipPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.didDrag && Math.hypot(dx, dy) > 6) {
      drag.didDrag = true;
    }

    if (drag.didDrag && stageRef.current && pipRef.current) {
      const nextPos = clampPipPosition(
        { x: drag.originX + dx, y: drag.originY + dy },
        stageRef.current.getBoundingClientRect(),
        pipRef.current.getBoundingClientRect(),
      );
      setPipPos(nextPos);
    }
  };

  const handlePipPointerEnd = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.type === 'pointerup' && drag.didDrag) {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 150);
    }
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleSelectAudioRoute = async (mode: AudioRouteMode) => {
    onAudioRouteChange(mode);
    setAudioNotice(null);
    const el = remoteVideoRef.current;
    if (el) {
      el.volume = getVolumeForAudioMode(mode);
      const sinkId = pickSinkIdForMode(mode, availableAudioOutputs);
      if (typeof el.setSinkId === 'function' && sinkId) {
        try {
          await el.setSinkId(sinkId);
        } catch {
          // Browser restricted sink change; volume profile still applies
        }
      } else if (mode === 'bluetooth' && !sinkId) {
        setAudioNotice('Pair a Bluetooth headset to route audio wirelessly.');
      }
    } else if (mode === 'bluetooth') {
      const sinkId = pickSinkIdForMode(mode, availableAudioOutputs);
      if (!sinkId) {
        setAudioNotice('Bluetooth audio routes automatically once paired.');
      }
    }
    setAudioSheetOpen(false);
  };

  const handleCopyCode = async () => {
    if (!callState.roomCode) return;
    try {
      await navigator.clipboard.writeText(callState.roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const formattedCode = callState.roomCode ? formatRoomCode(callState.roomCode) : '';
  const isWaiting = callState.phase === 'waiting';
  const isConnecting = callState.phase === 'connecting';
  const isConnected = callState.phase === 'connected';

  const renderAudioIcon = () => {
    if (audioRoute === 'bluetooth') return <Bluetooth className="h-5 w-5" />;
    if (audioRoute === 'normal') return <Phone className="h-5 w-5" />;
    return <Volume2 className="h-5 w-5" />;
  };

  const audioRouteLabel =
    audioRoute === 'bluetooth'
      ? 'Bluetooth'
      : audioRoute === 'normal'
        ? 'Normal'
        : 'Speaker';

  const renderRemoteVideoSurface = () => {
    const hasVideoTrack = Boolean(remoteStream && remoteStream.getVideoTracks().length > 0);
    return (
      <div
        ref={remoteContainerRef}
        className="relative h-full w-full overflow-hidden bg-slate-950"
      >
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          data-testid="remote-video-element"
          data-fit-mode={remoteFitMode}
          className={`h-full w-full ${
            remoteFitMode === 'contain' ? 'object-contain' : 'object-cover'
          } ${callState.remoteVideoOff || !hasVideoTrack ? 'hidden' : 'block'}`}
        />

        {(callState.remoteVideoOff || !hasVideoTrack) && (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-900 px-4 text-center text-white">
            <VideoOff className="h-7 w-7 text-slate-400 sm:h-8 sm:w-8" />
            <p className="text-sm font-semibold sm:text-base">{callState.remoteName}</p>
            <p className="text-xs text-slate-400">
              {callState.remoteVideoOff ? 'Camera is off' : 'Waiting for video feed...'}
            </p>
          </div>
        )}

        {callState.remoteMuted && (
          <div className="absolute bottom-20 left-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-800 shadow-sm backdrop-blur-md sm:bottom-24 sm:left-4 sm:px-3 sm:py-1.5 sm:text-xs">
            <MicOff className="h-3.5 w-3.5 text-red-500" />
            <span>{callState.remoteName} muted</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <main
      data-testid="call-stage"
      data-call-phase={callState.phase}
      className="relative flex h-dvh w-full flex-col overflow-hidden bg-slate-950"
    >
      <div ref={stageRef} className="relative flex-1 overflow-hidden">
        {isWaiting ? (
          <div className="relative h-full w-full">
            <LocalVideoView
              localMediaStream={localMediaStream}
              effects={effects}
              isCameraOff={isCameraOff}
              cameraError={cameraError}
              onRetryCamera={onRetryCamera}
              processorRef={processorRef}
              label="Your live video while waiting"
            />
          </div>
        ) : layoutMode === 'split' ? (
          <div className="grid h-full w-full grid-cols-1 gap-0.5 bg-black md:grid-cols-2">
            <div className="relative h-full w-full overflow-hidden">
              {renderRemoteVideoSurface()}
              <span className="absolute bottom-24 left-4 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-slate-900 backdrop-blur-md">
                {callState.remoteName}
              </span>
            </div>
            <div className="relative h-full w-full overflow-hidden bg-slate-900">
              <LocalVideoView
                localMediaStream={localMediaStream}
                effects={effects}
                isCameraOff={isCameraOff}
                cameraError={cameraError}
                onRetryCamera={onRetryCamera}
                processorRef={processorRef}
                label="Your live video"
              />
              <span className="absolute bottom-24 left-4 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-slate-900 backdrop-blur-md">
                {callState.localName || 'You'}
              </span>
            </div>
          </div>
        ) : (
          <div className="relative h-full w-full">
            <div className="h-full w-full">
              {isSwapped ? (
                <LocalVideoView
                  localMediaStream={localMediaStream}
                  effects={effects}
                  isCameraOff={isCameraOff}
                  cameraError={cameraError}
                  onRetryCamera={onRetryCamera}
                  processorRef={processorRef}
                  label="Your live video"
                />
              ) : (
                renderRemoteVideoSurface()
              )}
            </div>

            {/* Draggable Floating User Preview Box (auto-sized to device & camera shape) */}
            <button
              ref={pipRef}
              type="button"
              data-testid="local-pip-box"
              onPointerDown={handlePipPointerDown}
              onPointerMove={handlePipPointerMove}
              onPointerUp={handlePipPointerEnd}
              onPointerCancel={handlePipPointerEnd}
              onClick={() => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                setIsSwapped((prev) => !prev);
              }}
              aria-label="Drag to move preview box or tap to swap main video"
              style={
                pipPos
                  ? { transform: `translate3d(${pipPos.x}px, ${pipPos.y}px, 0)` }
                  : undefined
              }
              className={`group absolute z-20 touch-none select-none overflow-hidden rounded-2xl border-2 border-white bg-slate-900 shadow-xl cursor-grab active:cursor-grabbing ${
                pipIsPortrait ? 'aspect-[3/4] w-20 sm:w-28 md:w-32' : 'aspect-[4/3] w-28 sm:w-36 md:w-44'
              } ${pipPos ? 'left-0 top-0' : 'right-3 top-16 sm:right-6 sm:top-18'}`}
            >
              {isSwapped ? (
                renderRemoteVideoSurface()
              ) : (
                <LocalVideoView
                  localMediaStream={localMediaStream}
                  effects={effects}
                  isCameraOff={isCameraOff}
                  cameraError={cameraError}
                  processorRef={processorRef}
                  compact
                  label="Your floating video preview"
                />
              )}
              <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-900">
                {isSwapped ? callState.remoteName : 'You'}
              </span>
            </button>
          </div>
        )}

        {/* Top Minimal Frosted Call Header */}
        <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-2.5 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          <div className="pointer-events-auto flex max-w-[46vw] items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 shadow-sm backdrop-blur-md sm:max-w-xs sm:px-3.5 sm:py-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold leading-tight text-slate-900 sm:text-sm">
                {isWaiting ? 'Waiting to join' : callState.remoteName}
              </p>
              <div className="flex items-center gap-1 text-[10px] text-slate-500 sm:gap-1.5 sm:text-[11px]">
                {isConnected ? (
                  <span className="font-mono font-semibold tabular-nums text-slate-700">
                    {formatCallDuration(callState.durationSeconds)}
                  </span>
                ) : isConnecting ? (
                  <span>Connecting...</span>
                ) : (
                  <span>Share code</span>
                )}
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="truncate">{audioRouteLabel}</span>
              </div>
            </div>
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            {isWaiting && callState.roomCode && (
              <button
                type="button"
                onClick={handleCopyCode}
                data-testid="room-code-display"
                aria-label={`Copy room code ${formattedCode}`}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#0095F6] px-3 text-[11px] font-mono font-bold tracking-[0.1em] text-white shadow-md transition-colors hover:bg-[#0084db] sm:min-h-[42px] sm:gap-2 sm:px-3.5 sm:text-xs sm:tracking-[0.12em]"
              >
                <span>{formattedCode}</span>
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onFlipCamera}
              aria-label="Switch front or back camera"
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm backdrop-blur-md transition-colors hover:bg-white sm:min-h-[44px] sm:min-w-[44px]"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            {!isWaiting && (
              <button
                type="button"
                onClick={() => setLayoutMode((m) => (m === 'pip' ? 'split' : 'pip'))}
                aria-label={
                  layoutMode === 'pip'
                    ? 'Switch to split screen'
                    : 'Switch to picture in picture'
                }
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm backdrop-blur-md transition-colors hover:bg-white sm:min-h-[44px] sm:min-w-[44px]"
              >
                {layoutMode === 'pip' ? (
                  <Columns2 className="h-4 w-4" />
                ) : (
                  <PictureInPicture2 className="h-4 w-4" />
                )}
              </button>
            )}
          </div>
        </header>

        {/* Bottom Dock + Audio Output Sheet & Filters */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2.5 px-3 pb-4 pt-8 sm:px-6 sm:pb-6">
          {audioNotice && (
            <div className="pointer-events-auto rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-md">
              {audioNotice}
            </div>
          )}

          {showAudioSheet && (
            <div
              role="dialog"
              aria-label="Audio output options"
              className="pointer-events-auto w-full max-w-xs rounded-2xl bg-white/95 p-2 text-slate-900 shadow-xl backdrop-blur-xl"
            >
              <p className="px-3 py-1.5 text-xs font-semibold text-slate-500">
                Call Audio Output
              </p>
              <div className="space-y-1">
                {AUDIO_ROUTE_OPTIONS.map((option) => {
                  const selected = audioRoute === option.mode;
                  const subtitle =
                    option.mode === 'bluetooth'
                      ? getBluetoothStatusLabel(availableAudioOutputs)
                      : option.subtitle;
                  return (
                    <button
                      key={option.mode}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectAudioRoute(option.mode)}
                      className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'bg-[#0095F6]/10 text-[#0077c7]'
                          : 'text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                            selected
                              ? 'bg-[#0095F6] text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {option.mode === 'normal' && <Phone className="h-4 w-4" />}
                          {option.mode === 'speaker' && <Volume2 className="h-4 w-4" />}
                          {option.mode === 'bluetooth' && <Bluetooth className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{option.title}</p>
                          <p className="truncate text-[11px] text-slate-500">{subtitle}</p>
                        </div>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-[#0095F6]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {showEffects && (
            <div className="pointer-events-auto w-full max-w-2xl">
              <EffectsDrawer effects={effects} onChange={onEffectsChange} compact />
            </div>
          )}

          {/* Simple Phone-Friendly Auto-Scaling Call Controls */}
          <nav
            aria-label="Call controls"
            className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1.5 shadow-xl backdrop-blur-xl sm:gap-2.5 sm:px-4 sm:py-2"
          >
            <button
              type="button"
              onClick={onToggleCamera}
              aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
              aria-pressed={isCameraOff}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                isCameraOff
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {isCameraOff ? <VideoOff className="h-4 w-4 sm:h-5 sm:w-5" /> : <Video className="h-4 w-4 sm:h-5 sm:w-5" />}
            </button>

            <button
              type="button"
              onClick={onToggleMic}
              aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
              aria-pressed={isMicMuted}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                isMicMuted
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {isMicMuted ? <MicOff className="h-4 w-4 sm:h-5 sm:w-5" /> : <Mic className="h-4 w-4 sm:h-5 sm:w-5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                onRefreshAudioOutputs();
                setAudioSheetOpen(!showAudioSheet);
              }}
              aria-label={`Audio output: ${audioRouteLabel}. Change between Normal Call, Speaker, and Bluetooth`}
              aria-expanded={showAudioSheet}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                showAudioSheet || audioRoute === 'bluetooth'
                  ? 'bg-[#0095F6] text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {renderAudioIcon()}
            </button>

            <button
              type="button"
              onClick={() => {
                setEffectsOpen(!showEffects);
              }}
              aria-label="Toggle filters and backgrounds"
              aria-expanded={showEffects}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                showEffects
                  ? 'bg-[#0095F6] text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              <Sparkles className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>

            <button
              type="button"
              onClick={onToggleFaceFlip}
              aria-label="Swap camera left to right"
              aria-pressed={effects.isFaceFlipped}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                effects.isFaceFlipped
                  ? 'bg-[#0095F6] text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              <FlipHorizontal2 className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>

            <button
              type="button"
              onClick={onEndCall}
              aria-label="Cut call"
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#EF4444] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-red-600 active:scale-95 sm:h-12 sm:px-5"
            >
              <PhoneOff className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="hidden sm:inline">Cut</span>
            </button>
          </nav>
        </div>
      </div>
    </main>
  );
}
