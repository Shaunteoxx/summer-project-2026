// Runs the steps of the one command in order. `start(step)` begins one and gives
// back `done` (resolves to how it ended: 0, another exit code or a signal) and
// `stop()`, which ends every process the step started.
export async function runSteps(steps, { start, log, signal }) {
  const aborted = new Promise((resolve) => {
    if (signal?.aborted) resolve();
    else signal?.addEventListener('abort', resolve, { once: true });
  });
  for (const [index, step] of steps.entries()) {
    if (signal?.aborted) throw new Error(`interrupted (${signal.reason}) before step "${step.name}"`);
    log(`\n== ${index + 1}/${steps.length} ${step.name}`);
    const running = start(step);
    let end;
    try {
      end = await Promise.race([running.done, aborted.then(() => 'aborted')]);
    } finally {
      // Even a step that ended well can leave a process behind.
      await running.stop().catch((error) => log(`could not stop everything step "${step.name}" started: ${error.message}`));
    }
    if (signal?.aborted) throw new Error(`interrupted (${signal.reason}) during step "${step.name}"`);
    if (end !== 0) throw new Error(`step "${step.name}" failed (exit ${end})`);
  }
}
