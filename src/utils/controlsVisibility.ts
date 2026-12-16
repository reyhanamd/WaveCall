export const CONTROLS_AUTO_HIDE_MS = 2500;

export interface ControlsVisibilityPolicy {
  hasOpenOverlay: boolean;
}

export function shouldAutoHideControls(policy: ControlsVisibilityPolicy): boolean {
  return !policy.hasOpenOverlay;
}

export interface InactivityTimerScheduler {
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
}

export function createAutoHideController(
  onVisibilityChange: (visible: boolean) => void,
  delayMs = CONTROLS_AUTO_HIDE_MS,
  scheduler: InactivityTimerScheduler = {
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (id) => window.clearTimeout(id as number),
  },
) {
  let timerId: unknown = null;
  let paused = false;
  let visible = true;

  const cancel = () => {
    if (timerId !== null) {
      scheduler.clearTimer(timerId);
      timerId = null;
    }
  };

  const schedule = () => {
    cancel();
    if (paused) return;
    timerId = scheduler.setTimer(() => {
      timerId = null;
      visible = false;
      onVisibilityChange(false);
    }, delayMs);
  };

  const registerActivity = () => {
    if (!visible) {
      visible = true;
      onVisibilityChange(true);
    }
    schedule();
  };

  const setPaused = (nextPaused: boolean) => {
    paused = nextPaused;
    if (paused) {
      cancel();
      if (!visible) {
        visible = true;
        onVisibilityChange(true);
      }
    } else {
      schedule();
    }
  };

  const dispose = () => {
    cancel();
  };

  return {
    registerActivity,
    setPaused,
    dispose,
    isVisible: () => visible,
  };
}
