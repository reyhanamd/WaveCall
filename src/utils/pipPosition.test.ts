import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPipPosition, getInitialPipPosition } from './pipPosition';

test('getInitialPipPosition places preview in top-right inside container bounds', () => {
  const pos = getInitialPipPosition(
    { width: 390, height: 844 },
    { width: 112, height: 149 },
  );
  assert.deepEqual(pos, { x: 262, y: 72 });
});

test('clampPipPosition keeps draggable preview anywhere inside screen padding', () => {
  const container = { width: 1440, height: 900 };
  const pip = { width: 144, height: 192 };

  // Clamps negative top-left overshoot
  assert.deepEqual(clampPipPosition({ x: -50, y: -20 }, container, pip), { x: 12, y: 12 });

  // Preserves valid middle/bottom-left drag position
  assert.deepEqual(clampPipPosition({ x: 80, y: 620 }, container, pip), { x: 80, y: 620 });

  // Clamps bottom-right overshoot
  assert.deepEqual(clampPipPosition({ x: 2000, y: 1200 }, container, pip), {
    x: 1284,
    y: 696,
  });
});
