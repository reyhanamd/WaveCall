import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AR_OVERLAY_PRESETS,
  BACKGROUND_PRESETS,
  DEFAULT_EFFECTS_SETTINGS,
  INSTAGRAM_FILTERS,
  buildCanvasFilterString,
  getBackgroundById,
  getFilterById,
  hasActiveVideoEffects,
} from './filters';

test('filter catalog includes 12 Instagram filters starting with Normal', () => {
  assert.equal(INSTAGRAM_FILTERS.length, 12);
  assert.equal(INSTAGRAM_FILTERS[0].id, 'normal');
  assert.equal(getFilterById('clarendon').name, 'Clarendon');
});

test('background catalog includes blur, gradient, and custom photo modes', () => {
  assert.equal(BACKGROUND_PRESETS.length, 9);
  assert.equal(getBackgroundById('soft-blur').mode, 'blur');
  assert.equal(getBackgroundById('sunset-loft').mode, 'gradient');
  assert.equal(getBackgroundById('custom').mode, 'custom');
  assert.equal(AR_OVERLAY_PRESETS.length, 6);
});

test('buildCanvasFilterString combines filter, ring light, and beauty adjustments', () => {
  const normal = getFilterById('normal');
  assert.equal(buildCanvasFilterString(normal, 0, 0), 'none');

  const clarendon = getFilterById('clarendon');
  const combined = buildCanvasFilterString(clarendon, 50, 20);
  assert.ok(combined.includes('contrast(1.2)'));
  assert.ok(combined.includes('brightness(1.2)'));
  assert.ok(combined.includes('brightness(1.04)'));
});

test('hasActiveVideoEffects keeps preview and receiver left-to-right orientation synchronized', () => {
  assert.equal(hasActiveVideoEffects(DEFAULT_EFFECTS_SETTINGS), true);
  assert.equal(
    hasActiveVideoEffects({
      ...DEFAULT_EFFECTS_SETTINGS,
      isMirrored: false,
      isFaceFlipped: true,
    }),
    true,
  );
  assert.equal(
    hasActiveVideoEffects({
      ...DEFAULT_EFFECTS_SETTINGS,
      isMirrored: false,
      isFaceFlipped: false,
    }),
    false,
  );
});

