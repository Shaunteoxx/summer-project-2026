// Builds the timeline from what record and voice wrote, before the long render,
// so a story or script that no longer fits fails here by name.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverContent } from '../src/cover/cover.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'));

try {
  const script = await read('script.json');
  const voice = script.voice ? await read('public/generated/voice/manifest.json') : null;
  const shots = Object.fromEntries(
    await Promise.all(
      ['home-d', 'log-kopi', 'home-d1', 'period-sheet', 'phone-plan', 'friends'].map(async (shot) => [shot, await read(`public/generated/shots/${shot}.json`)])
    )
  );
  // A missing file is refused by the timeline, which names the beat.
  const notifications = await read('public/generated/notifications.json').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const timeline = buildTimeline({ script, voice, shots, notifications });
  reviewFrames(timeline);
  coverContent(shots);
  console.log(`${timeline.beats.length} beats, ${(timeline.durationInFrames / timeline.fps).toFixed(2)} s`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
