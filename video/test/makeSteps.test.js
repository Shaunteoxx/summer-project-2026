import { describe, expect, it } from 'vitest';
import { runSteps } from '../scripts/make/steps.js';

const names = ['record', 'voice', 'render'];

// Fake steps: each ends as `ends` says, or stays running until it is stopped.
const fake = (ends = {}, { stopFails } = {}) => {
  const events = [];
  const start = (step) => {
    events.push(`start ${step.name}`);
    let finish;
    const done = new Promise((resolve) => {
      finish = resolve;
      const end = ends[step.name] ?? 0;
      if (end !== 'runs') resolve(end);
    });
    return {
      done,
      stop: async () => {
        events.push(`stop ${step.name}`);
        finish('SIGTERM');
        if (stopFails === step.name) throw new Error('would not die');
      },
    };
  };
  return { events, start };
};
const run = (start, options) => runSteps(names.map((name) => ({ name })), { start, log: () => {}, ...options });

describe('the one command', () => {
  it('runs the steps in order, stopping what each one started', async () => {
    const { events, start } = fake();
    await run(start);
    expect(events).toEqual(['start record', 'stop record', 'start voice', 'stop voice', 'start render', 'stop render']);
  });

  it('stops at the first failing step, names it, and still cleans up after it', async () => {
    const { events, start } = fake({ voice: 1 });
    await expect(run(start)).rejects.toThrow('step "voice" failed (exit 1)');
    expect(events).toEqual(['start record', 'stop record', 'start voice', 'stop voice']);
  });

  it('on an interrupt stops the running step and starts no other', async () => {
    const { events, start } = fake({ voice: 'runs' });
    const interrupt = new AbortController();
    const running = run(start, { signal: interrupt.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    interrupt.abort('SIGINT');
    await expect(running).rejects.toThrow('interrupted (SIGINT) during step "voice"');
    expect(events).toEqual(['start record', 'stop record', 'start voice', 'stop voice']);
  });

  it('starts nothing once interrupted', async () => {
    const { events, start } = fake();
    const interrupt = new AbortController();
    interrupt.abort('SIGINT');
    await expect(run(start, { signal: interrupt.signal })).rejects.toThrow('interrupted');
    expect(events).toEqual([]);
  });

  it('keeps the failure when cleaning up fails too', async () => {
    const { start } = fake({ record: 2 }, { stopFails: 'record' });
    const said = [];
    await expect(run(start, { log: (line) => said.push(line) })).rejects.toThrow('step "record" failed (exit 2)');
    expect(said.join('\n')).toMatch(/could not stop.*"record".*would not die/);
  });
});
