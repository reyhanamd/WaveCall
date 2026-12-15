import { useEffect, useState, type RefObject } from 'react';
import { getVideoFitMode, type VideoFitMode } from '../utils/videoLayout';

export function useResponsiveVideoFit(
  containerRef: RefObject<HTMLElement | null>,
  mediaRef: RefObject<HTMLVideoElement | HTMLCanvasElement | null>,
  deps: readonly unknown[] = [],
): {
  fitMode: VideoFitMode;
  isPortraitMedia: boolean;
} {
  const [fitMode, setFitMode] = useState<VideoFitMode>('cover');
  const [isPortraitMedia, setIsPortraitMedia] = useState(false);

  useEffect(() => {
    const updateFit = () => {
      const container = containerRef.current;
      const media = mediaRef.current;
      if (!container || !media) return;

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const vw =
        media instanceof HTMLVideoElement ? media.videoWidth : media.width;
      const vh =
        media instanceof HTMLVideoElement ? media.videoHeight : media.height;

      if (vw > 0 && vh > 0) {
        setIsPortraitMedia(vh > vw);
        setFitMode(getVideoFitMode(vw, vh, cw, ch));
      }
    };

    updateFit();

    const container = containerRef.current;
    const media = mediaRef.current;
    const observer =
      typeof ResizeObserver !== 'undefined' && container
        ? new ResizeObserver(updateFit)
        : null;
    if (observer && container) {
      observer.observe(container);
    }

    if (media instanceof HTMLVideoElement) {
      media.addEventListener('loadedmetadata', updateFit);
      media.addEventListener('resize', updateFit);
    }

    const pollId = window.setInterval(updateFit, 500);
    window.addEventListener('resize', updateFit);

    return () => {
      observer?.disconnect();
      if (media instanceof HTMLVideoElement) {
        media.removeEventListener('loadedmetadata', updateFit);
        media.removeEventListener('resize', updateFit);
      }
      window.clearInterval(pollId);
      window.removeEventListener('resize', updateFit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { fitMode, isPortraitMedia };
}
