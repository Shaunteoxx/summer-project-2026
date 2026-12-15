// Speaks every script line in the script's voice and writes the voice manifest
// the timeline reads.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loudness, readWav } from '../../src/voice/loudness.js';
import { mapWords } from '../../src/voice/mapWords.js';
import { FPS } from '../../src/timeline/fps.js';
import { root, speak } from './kokoro.mjs';

const script = JSON.parse(await readFile(path.join(root, 'script.json'), 'utf8'));
if (!script.voice) throw new Error('script.json names no voice');

const publicDir = path.join(root, 'public');
const files = script.beats.map((beat) => `generated/voice/${script.voice}/${beat.id}.wav`);
await mkdir(path.join(publicDir, 'generated/voice', script.voice), { recursive: true });
const spoken = speak(script.beats.map((beat, i) => ({ voice: script.voice, text: beat.spoken, file: path.join(publicDir, files[i]) })));

const lines = Object.fromEntries(
  await Promise.all(
    script.beats.map(async (beat, i) => {
      const { rate, samples } = readWav(await readFile(path.join(publicDir, files[i])));
      const { frames, levelDb } = loudness(samples, rate, FPS);
      return [
        beat.id,
        {
          spoken: beat.spoken,
          caption: beat.caption,
          file: files[i],
          seconds: spoken[i].seconds,
          words: mapWords(beat, spoken[i].tokens),
          loudness: frames,
          levelDb,
        },
      ];
    }),
  ),
);
const manifest = path.join(publicDir, 'generated/voice/manifest.json');
await writeFile(manifest, JSON.stringify({ voice: script.voice, lines }, null, 2));
for (const beat of script.beats) console.log(`${beat.id} ${lines[beat.id].seconds} s`);
console.log(manifest);
