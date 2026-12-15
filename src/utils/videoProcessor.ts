import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import {
  buildCanvasFilterString,
  DEFAULT_EFFECTS_SETTINGS,
  getBackgroundById,
  getFilterById,
  type VideoEffectsSettings,
} from './filters';
import { buildFeatheredAlphaMask } from './segmentationMask';
import { computeMatchedCanvasSize } from './videoLayout';

interface Particle {
  x: number;
  y: number;
  size: number;
  speed: number;
  phase: number;
}

export class VideoEffectsProcessor {
  private outputCanvas: HTMLCanvasElement;
  private outputCtx: CanvasRenderingContext2D;
  private fgCanvas: HTMLCanvasElement;
  private fgCtx: CanvasRenderingContext2D;
  private segInputCanvas: HTMLCanvasElement;
  private segInputCtx: CanvasRenderingContext2D;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private maskImageData: ImageData | null = null;
  private prevAlphaMask: Float32Array | null = null;

  private segmenter: ImageSegmenter | null = null;
  private segmenterPromise: Promise<void> | null = null;
  private lastSegTimestamp = 0;
  private isStopped = false;

  private bgImage: HTMLImageElement | null = null;
  private lastBgUrl: string | null = null;
  private timerId: number | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private isVideoMuted = false;
  private settings: VideoEffectsSettings;
  private stream: MediaStream | null = null;
  private startTime = performance.now();
  private particles: Particle[];
  private listeners = new Set<() => void>();

  constructor(initialSettings: VideoEffectsSettings) {
    this.settings = { ...initialSettings };

    this.outputCanvas = document.createElement('canvas');
    this.outputCanvas.width = 640;
    this.outputCanvas.height = 480;
    const outCtx = this.outputCanvas.getContext('2d');
    if (!outCtx) throw new Error('Unable to acquire 2D context');
    this.outputCtx = outCtx;

    this.fgCanvas = document.createElement('canvas');
    this.fgCanvas.width = 640;
    this.fgCanvas.height = 480;
    const fgCtx = this.fgCanvas.getContext('2d');
    if (!fgCtx) throw new Error('Unable to acquire foreground 2D context');
    this.fgCtx = fgCtx;

    this.segInputCanvas = document.createElement('canvas');
    this.segInputCanvas.width = 256;
    this.segInputCanvas.height = 192;
    const segInCtx = this.segInputCanvas.getContext('2d');
    if (!segInCtx) throw new Error('Unable to acquire segmentation input 2D context');
    this.segInputCtx = segInCtx;

    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = 256;
    this.maskCanvas.height = 192;
    const mCtx = this.maskCanvas.getContext('2d');
    if (!mCtx) throw new Error('Unable to acquire mask 2D context');
    this.maskCtx = mCtx;

    this.particles = Array.from({ length: 16 }, (_, idx) => ({
      x: (idx * 0.062 + 0.04) % 1,
      y: (idx * 0.13 + 0.1) % 1,
      size: 8 + (idx % 5) * 4,
      speed: 0.08 + (idx % 4) * 0.035,
      phase: idx * 0.9,
    }));
  }

  setSourceVideo(video: HTMLVideoElement | null): void {
    this.videoEl = video;
  }

  setVideoMuted(isVideoMuted: boolean): void {
    this.isVideoMuted = isVideoMuted;
  }

  updateSettings(next: VideoEffectsSettings): void {
    this.settings = { ...next };
    if (next.backgroundId !== 'none') {
      void this.ensureSegmenterLoaded();
    } else {
      this.prevAlphaMask = null;
    }

    if (next.customBgDataUrl && next.customBgDataUrl !== this.lastBgUrl) {
      this.lastBgUrl = next.customBgDataUrl;
      const img = new Image();
      img.src = next.customBgDataUrl;
      img.onload = () => {
        this.bgImage = img;
      };
    } else if (!next.customBgDataUrl) {
      this.lastBgUrl = null;
      this.bgImage = null;
    }
  }

  private async ensureSegmenterLoaded(): Promise<void> {
    if (this.segmenter || this.segmenterPromise || this.isStopped) {
      return this.segmenterPromise ?? undefined;
    }

    this.segmenterPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        let instance: ImageSegmenter | null = null;
        try {
          instance = await ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/selfie_segmenter.tflite',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
        } catch {
          instance = await ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/selfie_segmenter.tflite',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
        }

        if (this.isStopped) {
          instance.close();
          return;
        }
        this.segmenter = instance;
      } catch {
        // Keep graceful fallback if WASM segmentation is unavailable
      }
    })();

    return this.segmenterPromise;
  }

  getOutputStream(fps = 24): MediaStream {
    if (!this.stream) {
      this.stream = this.outputCanvas.captureStream(fps);
    }
    return this.stream;
  }

  getCanvasElement(): HTMLCanvasElement {
    return this.outputCanvas;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    this.isStopped = false;
    if (this.timerId !== null) return;
    this.renderFrame();
    this.timerId = window.setInterval(() => {
      if (!document.hidden) {
        this.renderFrame();
      }
    }, 42);
  }

  stop(): void {
    this.isStopped = true;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.segmenter) {
      try {
        this.segmenter.close();
      } catch {
        // Ignore close errors
      }
      this.segmenter = null;
    }
    this.prevAlphaMask = null;
    this.listeners.clear();
  }

  renderSingleFrameNow(): void {
    this.renderFrame();
  }

  clearSessionData(): void {
    this.settings = { ...DEFAULT_EFFECTS_SETTINGS };
    this.bgImage = null;
    this.lastBgUrl = null;
    this.prevAlphaMask = null;
    this.maskImageData = null;
    this.outputCtx.clearRect(0, 0, this.outputCanvas.width, this.outputCanvas.height);
    this.fgCtx.clearRect(0, 0, this.fgCanvas.width, this.fgCanvas.height);
    this.segInputCtx.clearRect(0, 0, this.segInputCanvas.width, this.segInputCanvas.height);
    this.maskCtx.clearRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
  }

  private syncCanvasDimensionsToVideo(video: HTMLVideoElement): void {
    const out = computeMatchedCanvasSize(video.videoWidth, video.videoHeight, 640);
    if (this.outputCanvas.width !== out.width || this.outputCanvas.height !== out.height) {
      this.outputCanvas.width = out.width;
      this.outputCanvas.height = out.height;
      this.fgCanvas.width = out.width;
      this.fgCanvas.height = out.height;
    }

    const seg = computeMatchedCanvasSize(video.videoWidth, video.videoHeight, 256);
    if (this.segInputCanvas.width !== seg.width || this.segInputCanvas.height !== seg.height) {
      this.segInputCanvas.width = seg.width;
      this.segInputCanvas.height = seg.height;
      this.prevAlphaMask = null;
      this.maskImageData = null;
    }
  }

  private renderFrame(): void {
    const ctx = this.outputCtx;
    const elapsedSec = (performance.now() - this.startTime) / 1000;

    const hasLiveVideo =
      !this.isVideoMuted &&
      this.videoEl !== null &&
      this.videoEl.readyState >= 2 &&
      this.videoEl.videoWidth > 0;

    if (hasLiveVideo && this.videoEl) {
      this.syncCanvasDimensionsToVideo(this.videoEl);
    }

    const w = this.outputCanvas.width;
    const h = this.outputCanvas.height;

    ctx.save();
    ctx.clearRect(0, 0, w, h);

    if (!hasLiveVideo || !this.videoEl) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      this.listeners.forEach((fn) => fn());
      return;
    }

    const filter = getFilterById(this.settings.filterId);
    const background = getBackgroundById(this.settings.backgroundId);
    const filterCss = buildCanvasFilterString(
      filter,
      this.settings.beautyLevel,
      this.settings.ringLightLevel,
    );

    // 1. Background + Real Person Segmentation Foreground Pass
    if (background.mode === 'none') {
      this.drawVideoTransformed(ctx, this.videoEl, w, h, filterCss);
    } else if (background.mode === 'blur') {
      const blurCss =
        filterCss === 'none'
          ? `blur(${background.blurRadius}px)`
          : `${filterCss} blur(${background.blurRadius}px)`;
      this.drawVideoTransformed(ctx, this.videoEl, w, h, blurCss);
      this.compositeSegmentedPerson(ctx, this.videoEl, w, h, filterCss);
    } else {
      if (background.mode === 'custom' && this.bgImage) {
        ctx.save();
        ctx.filter = filterCss;
        this.drawImageCover(ctx, this.bgImage, w, h);
        ctx.restore();
      } else {
        this.drawGradientBackdrop(ctx, w, h, background.gradientStops, filterCss);
      }
      this.compositeSegmentedPerson(ctx, this.videoEl, w, h, filterCss);
    }

    // 2. Beauty soft-focus bloom pass
    if (this.settings.beautyLevel > 5) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = (this.settings.beautyLevel / 100) * 0.16;
      ctx.filter = 'blur(8px)';
      ctx.drawImage(this.outputCanvas, 0, 0, w, h);
      ctx.restore();
    }

    // 3. Filter tint blend
    if (filter.tintColor && filter.tintOpacity > 0) {
      ctx.save();
      ctx.globalCompositeOperation = filter.tintBlend;
      ctx.globalAlpha = filter.tintOpacity;
      ctx.fillStyle = filter.tintColor;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 4. Vignette
    if (filter.vignetteOpacity > 0) {
      this.drawVignette(ctx, w, h, filter.vignetteOpacity);
    }

    // 5. AR Overlay / Frame
    this.drawArOverlay(ctx, w, h, elapsedSec);

    ctx.restore();
    this.listeners.forEach((fn) => fn());
  }

  private drawVideoTransformed(
    ctx: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    w: number,
    h: number,
    filterCss: string,
  ): void {
    ctx.save();
    ctx.filter = filterCss;
    if (this.settings.isMirrored) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    this.drawImageCover(ctx, video, w, h);
    ctx.restore();
  }

  private compositeSegmentedPerson(
    ctx: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    w: number,
    h: number,
    filterCss: string,
  ): void {
    // Draw the full-res filtered & mirrored camera frame into fgCanvas
    const fg = this.fgCtx;
    fg.save();
    fg.clearRect(0, 0, w, h);
    fg.filter = filterCss;
    if (this.settings.isMirrored) {
      fg.translate(w, 0);
      fg.scale(-1, 1);
    }
    this.drawImageCover(fg, video, w, h);
    fg.restore();

    let segmentedSuccessfully = false;

    if (this.segmenter) {
      // Feed clean un-filtered 256x192 frame (matching 4:3 crop & mirror) to segmenter
      const sw = this.segInputCanvas.width;
      const sh = this.segInputCanvas.height;
      const segCtx = this.segInputCtx;
      segCtx.save();
      segCtx.clearRect(0, 0, sw, sh);
      if (this.settings.isMirrored) {
        segCtx.translate(sw, 0);
        segCtx.scale(-1, 1);
      }
      this.drawImageCover(segCtx, video, sw, sh);
      segCtx.restore();

      const timestamp = Math.max(
        this.lastSegTimestamp + 1,
        Math.round(performance.now()),
      );
      this.lastSegTimestamp = timestamp;

      try {
        this.segmenter.segmentForVideo(this.segInputCanvas, timestamp, (result) => {
          const masks = result.confidenceMasks;
          if (!masks || masks.length === 0) return;
          const personMask = masks.length > 1 ? masks[1] : masks[0];
          const mw = personMask.width;
          const mh = personMask.height;
          if (mw === 0 || mh === 0) return;

          if (
            this.maskCanvas.width !== mw ||
            this.maskCanvas.height !== mh ||
            !this.maskImageData
          ) {
            this.maskCanvas.width = mw;
            this.maskCanvas.height = mh;
            this.maskImageData = this.maskCtx.createImageData(mw, mh);
          }

          const confidence = personMask.getAsFloat32Array();
          this.prevAlphaMask = buildFeatheredAlphaMask(
            confidence,
            this.prevAlphaMask,
            this.maskImageData.data,
          );
          this.maskCtx.putImageData(this.maskImageData, 0, 0);

          fg.save();
          fg.globalCompositeOperation = 'destination-in';
          fg.filter = 'blur(2.5px)';
          fg.drawImage(this.maskCanvas, 0, 0, w, h);
          fg.restore();
          segmentedSuccessfully = true;
        });
      } catch {
        segmentedSuccessfully = false;
      }
    }

    if (!segmentedSuccessfully) {
      // Brief soft fallback only during the initial ~300ms model warmup
      fg.save();
      fg.globalCompositeOperation = 'destination-in';
      const maskGrad = fg.createRadialGradient(
        w * 0.5,
        h * 0.52,
        w * 0.16,
        w * 0.5,
        h * 0.54,
        w * 0.44,
      );
      maskGrad.addColorStop(0, 'rgba(0,0,0,1)');
      maskGrad.addColorStop(0.62, 'rgba(0,0,0,0.95)');
      maskGrad.addColorStop(0.84, 'rgba(0,0,0,0.45)');
      maskGrad.addColorStop(1, 'rgba(0,0,0,0)');
      fg.fillStyle = maskGrad;
      fg.fillRect(0, 0, w, h);
      fg.restore();
    }

    ctx.drawImage(this.fgCanvas, 0, 0, w, h);
  }

  private drawImageCover(
    ctx: CanvasRenderingContext2D,
    source: HTMLVideoElement | HTMLImageElement,
    w: number,
    h: number,
  ): void {
    const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    if (!sw || !sh) return;

    const targetRatio = w / h;
    const sourceRatio = sw / sh;
    let sx = 0;
    let sy = 0;
    let sWidth = sw;
    let sHeight = sh;

    if (sourceRatio > targetRatio) {
      sWidth = sh * targetRatio;
      sx = (sw - sWidth) / 2;
    } else {
      sHeight = sw / targetRatio;
      sy = (sh - sHeight) / 2;
    }

    ctx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, w, h);
  }

  private drawGradientBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    stops: [string, string, string],
    filterCss: string,
  ): void {
    ctx.save();
    ctx.filter = filterCss;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, stops[0]);
    grad.addColorStop(0.55, stops[1]);
    grad.addColorStop(1, stops[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  private drawVignette(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    opacity: number,
  ): void {
    ctx.save();
    const grad = ctx.createRadialGradient(
      w / 2,
      h / 2,
      w * 0.24,
      w / 2,
      h / 2,
      w * 0.68,
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${opacity})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  private drawArOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    elapsedSec: number,
  ): void {
    const mode = this.settings.arOverlayId;
    if (mode === 'none') return;

    ctx.save();
    if (mode === 'vignette') {
      this.drawVignette(ctx, w, h, 0.45);
    } else if (mode === 'film-35mm') {
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillRect(0, h - 24, w, 24);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      for (let x = 22; x < w; x += 44) {
        ctx.fillRect(x, 6, 20, 12);
        ctx.fillRect(x, h - 18, 20, 12);
      }
    } else if (mode === 'polaroid') {
      ctx.strokeStyle = '#fafafa';
      ctx.lineWidth = 24;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.fillStyle = '#fafafa';
      ctx.fillRect(0, h - 52, w, 52);
    } else if (mode === 'heart-aura') {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const p of this.particles) {
        const yNorm = (1 - ((p.y + elapsedSec * p.speed) % 1)) * (h * 0.86) + h * 0.06;
        const xPos = p.x * w + Math.sin(elapsedSec * 1.8 + p.phase) * 14;
        ctx.globalAlpha = 0.55;
        ctx.font = `${p.size + 6}px sans-serif`;
        ctx.fillText('❤️', xPos, yNorm);
      }
    } else if (mode === 'sparkle-dust') {
      for (const p of this.particles) {
        const pulse = 0.35 + 0.65 * Math.abs(Math.sin(elapsedSec * 2.2 + p.phase));
        ctx.globalAlpha = pulse * 0.75;
        ctx.fillStyle = '#fffbeb';
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.size * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
