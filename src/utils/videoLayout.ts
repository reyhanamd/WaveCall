export interface VideoDimensions {
  width: number;
  height: number;
}

export type VideoFitMode = 'cover' | 'contain';

function roundEven(value: number, min = 2): number {
  const rounded = Math.round(value / 2) * 2;
  return Math.max(min, rounded);
}

/**
 * Computes camera request dimensions matching the device's viewport orientation
 * so mobile browsers do not sensor-crop a portrait camera into landscape 16:9.
 */
export function getPreferredCameraVideoConstraints(
  facingMode: 'user' | 'environment',
  viewportWidth: number,
  viewportHeight: number,
): MediaTrackConstraints {
  const isPortraitViewport = viewportHeight > viewportWidth;
  if (isPortraitViewport) {
    return {
      width: { ideal: 720 },
      height: { ideal: 1280 },
      facingMode,
    };
  }
  return {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    facingMode,
  };
}

/**
 * Computes canvas dimensions that match the live camera's natural orientation
 * and aspect ratio (with even pixel dimensions for WebRTC encoders) instead of
 * forcing portrait phone streams into a cropped landscape 4:3 frame.
 */
export function computeMatchedCanvasSize(
  videoWidth: number,
  videoHeight: number,
  maxLongEdge = 640,
): VideoDimensions {
  if (videoWidth <= 0 || videoHeight <= 0) {
    return { width: maxLongEdge, height: roundEven((maxLongEdge * 3) / 4) };
  }

  if (videoWidth >= videoHeight) {
    const scale = Math.min(1, maxLongEdge / videoWidth);
    const width = roundEven(Math.min(maxLongEdge, videoWidth * scale), 64);
    const height = roundEven((width * videoHeight) / videoWidth, 64);
    return { width, height };
  }

  const scale = Math.min(1, maxLongEdge / videoHeight);
  const height = roundEven(Math.min(maxLongEdge, videoHeight * scale), 64);
  const width = roundEven((height * videoWidth) / videoHeight, 64);
  return { width, height };
}

/**
 * Chooses 'contain' whenever video orientation differs from container orientation
 * (e.g. mobile portrait video on desktop) or aspect mismatch would overly crop/zoom faces.
 */
export function getVideoFitMode(
  videoWidth: number,
  videoHeight: number,
  containerWidth: number,
  containerHeight: number,
): VideoFitMode {
  if (
    videoWidth <= 0 ||
    videoHeight <= 0 ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return 'cover';
  }

  const videoIsPortrait = videoHeight > videoWidth;
  const containerIsPortrait = containerHeight > containerWidth;
  if (videoIsPortrait !== containerIsPortrait) {
    return 'contain';
  }

  const videoRatio = videoWidth / videoHeight;
  const containerRatio = containerWidth / containerHeight;
  const mismatch = Math.max(videoRatio / containerRatio, containerRatio / videoRatio);

  return mismatch > 1.45 ? 'contain' : 'cover';
}
