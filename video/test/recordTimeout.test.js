import { describe, expect, it } from 'vitest';
import { withTimeout } from '../scripts/record/timeout.js';

const never = () => new Promise(() => {});

describe('withTimeout', () => {
  it('hands back what finishes in time', async () => {
    await expect(withTimeout(Promise.resolve(7), 50, () => 'x')).resolves.toBe(7);
  });

  it('passes on the failure of what it waits for', async () => {
    await expect(withTimeout(Promise.reject(new Error('boom')), 50, () => 'x')).rejects.toThrow('boom');
  });

  it('fails a call that never answers, naming the shot it was in', async () => {
    let shot = 'home-d';
    const waiting = withTimeout(never(), 20, () => `${shot}: Input.dispatchTouchEvent`);
    shot = 'log-kopi';
    // The shot is read when the time runs out, not when the call began.
    await expect(waiting).rejects.toThrow('log-kopi: Input.dispatchTouchEvent did not answer in 0.02 s');
  });

  it('leaves no timer running once the call has answered', async () => {
    const started = Date.now();
    await withTimeout(Promise.resolve(), 60_000, () => 'x');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
