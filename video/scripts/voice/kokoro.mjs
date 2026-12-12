// Runs synth.py in the project's own Python environment.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { espeakDataDir } from './espeakData.js';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

// The folder espeak should read, copying it out of the environment first if its
// path there is too long. The copy is kept per package version and reused.
function espeakData(python) {
  const script = 'import espeakng_loader as e, importlib.metadata as m; print(m.version("espeakng-loader")); print(e.get_data_path())';
  const [version, installed] = execFileSync(python, ['-c', script]).toString().trim().split('\n');
  const copy = path.join(tmpdir(), `espeak-ng-data-${version}`);
  const dir = espeakDataDir(installed, copy);
  if (dir === copy && !existsSync(copy)) {
    // Copied aside and renamed, so a stopped run never leaves half a copy.
    const partial = `${copy}.${process.pid}`;
    cpSync(installed, partial, { recursive: true });
    try {
      renameSync(partial, copy);
    } catch (error) {
      rmSync(partial, { recursive: true, force: true });
      if (!existsSync(copy)) throw error;
    }
  }
  return dir;
}

export function speak(jobs) {
  const python = path.join(root, '.venv/bin/python');
  if (!existsSync(python)) throw new Error('no Python environment: run npm run voice:setup');
  const output = execFileSync(python, [path.join(root, 'scripts/voice/synth.py')], {
    input: JSON.stringify({ jobs }),
    env: { ...process.env, HF_HOME: path.join(root, 'models'), ESPEAK_DATA_DIR: espeakData(python) },
    stdio: ['pipe', 'pipe', 'inherit'],
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(output.toString().trim().split('\n').at(-1));
}
