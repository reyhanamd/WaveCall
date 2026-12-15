import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFeatheredAlphaMask, smoothstep } from './segmentationMask';

test('smoothstep clamps and smoothly interpolates mask edges', () => {
  assert.equal(smoothstep(0.28, 0.72, 0.1), 0);
  assert.equal(smoothstep(0.28, 0.72, 0.9), 1);
  const mid = smoothstep(0.28, 0.72, 0.5);
  assert.ok(Math.abs(mid - 0.5) < 1e-6);
});

test('buildFeatheredAlphaMask converts confidence floats into temporally smoothed RGBA alpha', () => {
  const confidence = new Float32Array([0.05, 0.5, 0.95]);
  const rgba = new Uint8ClampedArray(12);

  const first = buildFeatheredAlphaMask(confidence, null, rgba);
  assert.equal(rgba[3], 0);
  assert.ok(rgba[7] >= 120 && rgba[7] <= 136);
  assert.equal(rgba[11], 255);

  // Sudden drop should be damped by temporal smoothing rather than snapping abruptly
  const secondFrame = new Float32Array([0.05, 0.5, 0.0]);
  buildFeatheredAlphaMask(secondFrame, first, rgba, { temporalBlend: 0.7 });
  assert.ok(rgba[11] > 60 && rgba[11] < 95);
});
