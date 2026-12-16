import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTROLS_AUTO_HIDE_MS,
  createAutoHideController,
  shouldAutoHideControls,
} from './controlsVisibility';

test('CONTROLS_AUTO_HIDE_MS is strictly 2500ms (2.5 seconds)', () => {
  assert.equal(CONTROLS_AUTO_HIDE_MS, 2500);
  assert.equal(shouldAutoHideControls({ hasOpenOverlay: false }), true);
  assert.equal(shouldAutoHideControls({ hasOpenOverlay: true }), false);
});

test('createAutoHideController hides after 2.5s of no touch and reveals on touch', () => {
  const scheduled: Array<{ id: number; fn: () => void; ms: number; cleared: boolean }> = [];
  let nextId = 1;
  const states: boolean[] = [];

  const controller = createAutoHideController(
    (visible) => states.push(visible),
    CONTROLS_AUTO_HIDE_MS,
    {
      setTimer: (fn, ms) => {
        const entry = { id: nextId++, fn, ms, cleared: false };
        scheduled.push(entry);
        return entry.id;
      },
      clearTimer: (id) => {
        const target = scheduled.find((item) => item.id === id);
        if (target) target.cleared = true;
      },
    },
  );

  controller.registerActivity();
  assert.equal(controller.isVisible(), true);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms, 2500);

  // Touching again before 2.5s cancels previous timer and starts fresh 2.5s countdown
  controller.registerActivity();
  assert.equal(scheduled[0].cleared, true);
  assert.equal(scheduled.length, 2);

  // When 2.5s passes without touch, controls disappear
  scheduled[1].fn();
  assert.equal(controller.isVisible(), false);
  assert.deepEqual(states, [false]);

  // Touching screen brings buttons back immediately and starts a fresh 2.5s timer
  controller.registerActivity();
  assert.equal(controller.isVisible(), true);
  assert.deepEqual(states, [false, true]);
  assert.equal(scheduled.length, 3);

  // Opening Filters/Audio drawer pauses auto-hide, closing resumes 2.5s timer
  controller.setPaused(true);
  assert.equal(scheduled[2].cleared, true);
  controller.setPaused(false);
  assert.equal(scheduled.length, 4);
  assert.equal(scheduled[3].ms, 2500);

  controller.dispose();
  assert.equal(scheduled[3].cleared, true);
});
