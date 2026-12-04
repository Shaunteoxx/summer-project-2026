import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pausableTimer } from "@/lib/pausableTimer";

describe("pausableTimer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs out after its time", () => {
    const done = vi.fn();
    pausableTimer(done).start(1000);
    vi.advanceTimersByTime(999);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("carries on with what was left after a pause", () => {
    const done = vi.fn();
    const t = pausableTimer(done);
    t.start(1000);
    vi.advanceTimersByTime(400);
    t.pause();
    vi.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
    t.resume();
    vi.advanceTimersByTime(599);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("a second pause takes nothing more off, and resume while running does nothing", () => {
    const done = vi.fn();
    const t = pausableTimer(done);
    t.start(1000);
    vi.advanceTimersByTime(400);
    t.pause();
    vi.advanceTimersByTime(300);
    t.pause();
    t.resume();
    t.resume();
    vi.advanceTimersByTime(599);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("never runs out once cancelled", () => {
    const done = vi.fn();
    const t = pausableTimer(done);
    t.start(1000);
    t.cancel();
    vi.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
  });
});
