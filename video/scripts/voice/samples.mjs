// The hook in four voices, to pick one by ear.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { root, speak } from './kokoro.mjs';

const VOICES = [
  ['us-female', 'af_heart'],
  ['us-male', 'am_michael'],
  ['uk-female', 'bf_emma'],
  ['uk-male', 'bm_george'],
];

const script = JSON.parse(await readFile(path.join(root, 'script.json'), 'utf8'));
const dir = path.join(root, 'out/voice-samples');
await mkdir(dir, { recursive: true });
const jobs = VOICES.map(([label, voice]) => ({ voice, text: script.beats[0].spoken, file: path.join(dir, `${label}-${voice}.wav`) }));
speak(jobs);
for (const job of jobs) console.log(job.file);
