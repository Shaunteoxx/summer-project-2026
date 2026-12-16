import { describe, expect, it } from 'vitest';
import { processTree, parsePs } from '../scripts/make/processTree.js';

const row = (pid, ppid, born = `born ${pid}`) => ({ pid, ppid, born });

// A fake process table: `kill` removes a process unless it ignores the signal.
const world = (rows, { ignoresTerm = [] } = {}) => {
  let table = rows;
  const sent = [];
  return {
    sent,
    set: (next) => (table = next),
    list: async () => table,
    kill: (pid, signal) => {
      sent.push(`${signal} ${pid}`);
      if (signal === 'SIGTERM' && ignoresTerm.includes(pid)) return;
      table = table.filter((r) => r.pid !== pid);
    },
  };
};
const tree = (w) => processTree(10, { list: w.list, kill: w.kill, sleep: async () => {}, graceMs: 300 });

describe("a step's processes", () => {
  it('are the step and everything under it, nothing else', async () => {
    const w = world([row(1, 0), row(10, 1), row(11, 10), row(12, 11), row(99, 1)]);
    await tree(w).stop();
    expect(w.sent.sort()).toEqual(['SIGTERM 10', 'SIGTERM 11', 'SIGTERM 12']);
  });

  // Remotion starts its Chrome in a process group of its own, so only its
  // parentage ties it to the step, and that is lost once the step exits.
  it('are remembered after their parent has gone', async () => {
    const w = world([row(10, 1), row(11, 10), row(12, 11)]);
    const step = tree(w);
    await step.watch();
    w.set([row(12, 1)]);
    await step.stop();
    expect(w.sent).toEqual(['SIGTERM 12']);
  });

  it('are killed outright if they ignore the request', async () => {
    const w = world([row(10, 1), row(11, 10)], { ignoresTerm: [11] });
    await tree(w).stop();
    expect(w.sent).toContain('SIGKILL 11');
  });

  it('never include a later process that reused a pid', async () => {
    const w = world([row(10, 1), row(11, 10)]);
    const step = tree(w);
    await step.watch();
    w.set([row(11, 1, 'born later')]);
    await step.stop();
    expect(w.sent).toEqual([]);
  });

  it('are read from ps', () => {
    expect(parsePs('  10     1 Mon Dec 14 19:00:00 2026\n  11    10 Mon Dec 14 19:00:01 2026\n')).toEqual([
      row(10, 1, 'Mon Dec 14 19:00:00 2026'),
      row(11, 10, 'Mon Dec 14 19:00:01 2026'),
    ]);
  });
});
