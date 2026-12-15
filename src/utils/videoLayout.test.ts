import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMatchedCanvasSize,
  getPreferredCameraVideoConstraints,
  getVideoFitMode,
} from './videoLayout';

test('getPreferredCameraVideoConstraints requests portrait on mobile and landscape on desktop', () => {
  const mobile = getPreferredCameraVideoConstraints('user', 390, 844);
  assert.deepEqual(mobile.width, { ideal: 720 });
  assert.deepEqual(mobile.height, { ideal: 1280 });

  const desktop = getPreferredCameraVideoConstraints('user', 1440, 900);
  assert.deepEqual(desktop.width, { ideal: 1280 });
  assert.deepEqual(desktop.height, { ideal: 720 });
});

test('computeMatchedCanvasSize preserves portrait vs landscape orientation without cropping', () => {
  const portrait = computeMatchedCanvasSize(720, 1280, 640);
  assert.equal(portrait.height, 640);
  assert.equal(portrait.width, 360);
  assert.equal(portrait.width % 2, 0);
  assert.equal(portrait.height % 2, 0);

  const landscape = computeMatchedCanvasSize(1280, 720, 640);
  assert.equal(landscape.width, 640);
  assert.equal(landscape.height, 360);

  const segPortrait = computeMatchedCanvasSize(720, 1280, 256);
  assert.equal(segPortrait.height, 256);
  assert.equal(segPortrait.width, 144);
});

test('getVideoFitMode prevents oversized face zoom across mobile and desktop orientations', () => {
  // Portrait mobile video shown on desktop -> must contain (not zoom-crop)
  assert.equal(getVideoFitMode(480, 640, 1440, 900), 'contain');
  assert.equal(getVideoFitMode(360, 640, 1280, 720), 'contain');

  // Landscape desktop video shown on portrait phone -> must contain
  assert.equal(getVideoFitMode(1280, 720, 390, 844), 'contain');

  // Matching orientations within safe ratio -> cover fills screen cleanly
  assert.equal(getVideoFitMode(360, 640, 390, 844), 'cover');
  assert.equal(getVideoFitMode(1280, 720, 1440, 900), 'cover');
});
