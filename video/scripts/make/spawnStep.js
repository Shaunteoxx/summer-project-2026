// One step as a child process, and the way to stop everything it starts.
import { spawn } from 'node:child_process';
import { processTree } from './processTree.js';

export function spawnStep({ script }, { cwd }) {
  // A process group of its own, so a Ctrl-C reaches only the one command, which
  // then stops the step in order.
  const child = spawn(process.execPath, [script], { cwd, stdio: ['ignore', 'inherit', 'inherit'], detached: true });
  const done = new Promise((resolve) => {
    child.on('exit', (code, signal) => resolve(code ?? signal));
    child.on('error', (error) => resolve(error.message));
  });
  const tree = processTree(child.pid);
  let watching = Promise.resolve();
  const timer = setInterval(() => (watching = tree.watch().catch(() => {})), 250);

  const stop = async () => {
    clearInterval(timer);
    await watching;
    await tree.stop();
    // Anything the watch missed that is still in the step's group.
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
    await done;
  };
  return { done, stop };
}
