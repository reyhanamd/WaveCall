import { useEffect, useRef, type RefObject } from 'react';
import { useResponsiveVideoFit } from '../hooks/useResponsiveVideoFit';
import type { VideoEffectsProcessor } from '../utils/videoProcessor';

interface ProcessedVideoCanvasProps {
  processorRef: RefObject<VideoEffectsProcessor | null>;
  className?: string;
  label?: string;
}

export function ProcessedVideoCanvas({
  processorRef,
  className = '',
  label = 'Local camera preview',
}: ProcessedVideoCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const { fitMode } = useResponsiveVideoFit(containerRef, displayCanvasRef, [processorRef]);

  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    let waitRaf = 0;

    const draw = () => {
      const target = displayCanvasRef.current;
      const processor = processorRef.current;
      if (!target || !processor) return;
      const source = processor.getCanvasElement();
      if (target.width !== source.width || target.height !== source.height) {
        target.width = source.width;
        target.height = source.height;
      }
      const ctx = target.getContext('2d');
      if (ctx) {
        ctx.drawImage(source, 0, 0, target.width, target.height);
      }
    };

    const attach = () => {
      const processor = processorRef.current;
      if (!processor) {
        waitRaf = requestAnimationFrame(attach);
        return;
      }
      draw();
      unsubscribe = processor.subscribe(draw);
    };

    attach();

    return () => {
      if (waitRaf) cancelAnimationFrame(waitRaf);
      unsubscribe?.();
    };
  }, [processorRef]);

  return (
    <div ref={containerRef} className="h-full w-full overflow-hidden bg-slate-950">
      <canvas
        ref={displayCanvasRef}
        aria-label={label}
        data-testid="local-processed-canvas"
        data-fit-mode={fitMode}
        className={`block h-full w-full ${
          fitMode === 'contain' ? 'object-contain' : 'object-cover'
        } ${className}`}
      />
    </div>
  );
}
