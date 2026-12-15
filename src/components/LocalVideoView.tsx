import { useEffect, useRef, type RefObject } from 'react';
import { VideoOff } from 'lucide-react';
import { useResponsiveVideoFit } from '../hooks/useResponsiveVideoFit';
import type { VideoEffectsSettings } from '../utils/filters';
import type { VideoEffectsProcessor } from '../utils/videoProcessor';
import { hasActiveVideoEffects } from '../hooks/useWebRTCCall';
import { ProcessedVideoCanvas } from './ProcessedVideoCanvas';

interface LocalVideoViewProps {
  localMediaStream: MediaStream | null;
  effects: VideoEffectsSettings;
  isCameraOff: boolean;
  cameraError: string | null;
  onRetryCamera?: () => void;
  processorRef: RefObject<VideoEffectsProcessor | null>;
  compact?: boolean;
  label?: string;
}

export function LocalVideoView({
  localMediaStream,
  effects,
  isCameraOff,
  cameraError,
  onRetryCamera,
  processorRef,
  compact = false,
  label = 'Your camera video',
}: LocalVideoViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const useEffectsCanvas = hasActiveVideoEffects(effects);
  const hasLiveCamera = Boolean(localMediaStream && localMediaStream.getVideoTracks().length > 0);
  const { fitMode } = useResponsiveVideoFit(containerRef, nativeVideoRef, [
    localMediaStream,
    useEffectsCanvas,
    isCameraOff,
  ]);

  useEffect(() => {
    const el = nativeVideoRef.current;
    if (el && localMediaStream && !useEffectsCanvas) {
      el.srcObject = localMediaStream;
      el.play().catch(() => undefined);
    }
  }, [localMediaStream, useEffectsCanvas, isCameraOff]);

  if (isCameraOff || !hasLiveCamera) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-900 px-3 text-center text-white">
        <VideoOff className={compact ? 'h-5 w-5 text-slate-400' : 'h-6 w-6 sm:h-7 sm:w-7 text-slate-400'} />
        {!compact && (
          <>
            <p className="text-xs font-medium text-slate-200 sm:text-sm">
              {isCameraOff
                ? 'Camera is off'
                : cameraError || 'Camera access needed for video'}
            </p>
            {!isCameraOff && onRetryCamera && (
              <button
                type="button"
                onClick={onRetryCamera}
                className="min-h-[38px] rounded-full bg-[#0095F6] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0084db]"
              >
                Enable Camera
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  if (useEffectsCanvas) {
    return (
      <div
        data-mirrored={String(effects.isMirrored)}
        data-face-flipped={String(effects.isFaceFlipped)}
        className="h-full w-full"
      >
        <ProcessedVideoCanvas processorRef={processorRef} label={label} />
      </div>
    );
  }

  return (
    <div ref={containerRef} className="h-full w-full overflow-hidden bg-slate-950">
      <video
        ref={nativeVideoRef}
        autoPlay
        muted
        playsInline
        aria-label={label}
        data-testid="local-real-video"
        data-fit-mode={fitMode}
        data-mirrored={String(effects.isMirrored)}
        data-face-flipped={String(effects.isFaceFlipped)}
        className={`block h-full w-full ${
          fitMode === 'contain' ? 'object-contain' : 'object-cover'
        } ${effects.isMirrored ? '-scale-x-100' : ''}`}
      />
    </div>
  );
}
