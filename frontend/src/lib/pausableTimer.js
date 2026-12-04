/**
 * A countdown that can stop and carry on with what was left: an Undo toast's
 * clock, and the delete waiting on that Undo, which stops and restarts with it.
 */
export function pausableTimer(onDone) {
  let timer;
  let remaining = 0;
  let startedAt = 0;
  let running = false;
  const start = (ms) => {
    clearTimeout(timer);
    remaining = ms;
    startedAt = Date.now();
    running = true;
    timer = setTimeout(() => {
      running = false;
      onDone();
    }, ms);
  };
  return {
    start,
    /** Stop, keeping what is left. */
    pause() {
      if (!running) return;
      clearTimeout(timer);
      running = false;
      remaining = Math.max(0, remaining - (Date.now() - startedAt));
    },
    /** Carry on with what was left when paused. */
    resume() {
      if (!running) start(remaining);
    },
    /** Stop for good. */
    cancel() {
      clearTimeout(timer);
      running = false;
    },
  };
}
