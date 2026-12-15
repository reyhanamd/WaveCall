export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Converts a normalized [0..1] foreground confidence mask into a temporally smoothed
 * RGBA alpha buffer (black RGB with smoothstepped alpha channel) for destination-in compositing.
 */
export function buildFeatheredAlphaMask(
  confidence: Float32Array,
  prevAlpha: Float32Array | null,
  rgbaOut: Uint8ClampedArray,
  options: {
    lowThreshold?: number;
    highThreshold?: number;
    temporalBlend?: number;
  } = {},
): Float32Array {
  const lowThreshold = options.lowThreshold ?? 0.28;
  const highThreshold = options.highThreshold ?? 0.72;
  const temporalBlend = options.temporalBlend ?? 0.7;

  const count = confidence.length;
  const nextAlpha =
    prevAlpha && prevAlpha.length === count ? prevAlpha : new Float32Array(count);
  const hasPrev = Boolean(prevAlpha && prevAlpha.length === count);

  for (let i = 0; i < count; i += 1) {
    const target = smoothstep(lowThreshold, highThreshold, confidence[i]);
    const smoothed = hasPrev
      ? nextAlpha[i] * (1 - temporalBlend) + target * temporalBlend
      : target;
    nextAlpha[i] = smoothed;

    const px = i * 4;
    rgbaOut[px] = 0;
    rgbaOut[px + 1] = 0;
    rgbaOut[px + 2] = 0;
    rgbaOut[px + 3] = Math.round(Math.max(0, Math.min(1, smoothed)) * 255);
  }

  return nextAlpha;
}
