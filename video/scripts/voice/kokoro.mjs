// Runs synth.py in the project's own Python environment.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function speak(jobs) {
  const python = path.join(root, '.venv/bin/python');
  if (!existsSync(python)) throw new Error('no Python environment: run npm run voice:setup');
  const output = execFileSync(python, [path.join(root, 'scripts/voice/synth.py')], {
    input: JSON.stringify({ jobs }),
    env: { ...process.env, HF_HOME: path.join(root, 'models') },
    stdio: ['pipe', 'pipe', 'inherit'],
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(output.toString().trim().split('\n').at(-1));
}
