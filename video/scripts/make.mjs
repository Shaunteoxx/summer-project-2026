// `npm run make`: the whole video from scratch. Stops at the first step that
// fails, and leaves no process behind, however it ends.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnStep } from './make/spawnStep.js';
import { runSteps } from './make/steps.js';

const cwd = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const STEPS = [
  // The story backend, the app and headless Chrome live only inside this step.
  { name: 'record', script: 'scripts/record/record.mjs' },
  { name: 'voice', script: 'scripts/voice/lines.mjs' },
  { name: 'music', script: 'scripts/music/fetch.mjs' },
  { name: 'timeline', script: 'scripts/timeline.mjs' },
  // Master and no-music renders, mix and loudness, SRT, cover, review stills.
  { name: 'render', script: 'scripts/render.mjs' },
];

const interrupt = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => interrupt.abort(signal));

const started = Date.now();
try {
  await runSteps(STEPS, { start: (step) => spawnStep(step, { cwd }), log: console.log, signal: interrupt.signal });
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`\nMade in ${Math.floor(seconds / 60)} min ${seconds % 60} s: ${path.join(cwd, 'out')}`);
} catch (error) {
  console.error(`\n${error.message}`);
  process.exitCode = 1;
}
