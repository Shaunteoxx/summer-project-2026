// Every process under one pid, and a way to end them all. Parentage is read
// while the parents are alive (`watch`), because an orphan loses it.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const parsePs = (output) =>
  output
    .split('\n')
    .map((line) => line.match(/^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/))
    .filter(Boolean)
    .map(([, pid, ppid, born]) => ({ pid: Number(pid), ppid: Number(ppid), born }));

const ps = async () => parsePs((await run('ps', ['-A', '-o', 'pid=,ppid=,lstart='], { maxBuffer: 1 << 24 })).stdout);

const signalPid = (pid, signal) => {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
};

export function processTree(
  root,
  { list = ps, kill = signalPid, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), graceMs = 8000 } = {}
) {
  // pid -> start time, so a later process that reused a pid is left alone.
  const seen = new Map();
  let rootBorn;

  const watch = async () => {
    const table = await list();
    const byPid = new Map(table.map((r) => [r.pid, r]));
    const top = byPid.get(root);
    if (top && (rootBorn ??= top.born) === top.born) seen.set(root, top.born);
    for (let grew = true; grew; ) {
      grew = false;
      for (const { pid, ppid, born } of table) {
        if (seen.get(pid) === born) continue;
        const parent = byPid.get(ppid);
        if (parent && seen.get(ppid) === parent.born) {
          seen.set(pid, born);
          grew = true;
        }
      }
    }
    return table.filter((r) => seen.get(r.pid) === r.born);
  };

  const stop = async () => {
    let alive = await watch();
    for (const { pid } of alive) kill(pid, 'SIGTERM');
    for (let waited = 0; alive.length && waited < graceMs; waited += 100) {
      await sleep(100);
      alive = await watch();
    }
    for (const { pid } of alive) kill(pid, 'SIGKILL');
  };

  return { watch, stop };
}
