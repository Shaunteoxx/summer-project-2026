// The files to post, a master per music level still to choose from (or the one)
// and promo-no-music.mp4, each at TikTok's loudness, and the sound note.
import { renderMedia } from '@remotion/renderer';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TRACKS } from '../../src/timeline/pieces/music.js';
import { exportAtTarget } from '../music/loudness.mjs';
import { soundNote } from '../music/soundNote.mjs';

// The composition's sound for this timeline, over the picture already rendered.
export async function mixExport({ serveUrl, composition, timeline, video, output }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'promo-mix-'));
  try {
    const audio = path.join(dir, 'audio.wav');
    await renderMedia({
      serveUrl,
      composition: { ...composition, props: { ...composition.props, timeline } },
      codec: 'wav',
      sampleRate: 48000,
      outputLocation: audio,
    });
    return { name: path.basename(output), ...(await exportAtTarget({ video, audio, output })) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export const writeNote = async (file, { timeline, exports }) => {
  const licences = await readFile(new URL('../../public/sfx/LICENSES.md', import.meta.url), 'utf8');
  const track = TRACKS.find((t) => t.id === timeline.music?.id);
  await writeFile(file, soundNote({ licences, cues: timeline.cues, track, music: timeline.music, exports }));
};

export default async function mix({ serveUrl, composition, video, outDir }) {
  const { timeline } = composition.props;
  const exports = [];
  // An earlier render's masters must not stay beside this one's.
  for (const file of await readdir(outDir)) {
    if (/^promo-master.*\.mp4$/.test(file)) await rm(path.join(outDir, file));
  }
  if (timeline.masters.length === 0) console.log('no master: script.json names no music yet (npm run music:preview renders one per track)');
  for (const { name, music } of timeline.masters) {
    const output = path.join(outDir, name);
    exports.push(await mixExport({ serveUrl, composition, timeline: { ...timeline, music }, video, output }));
  }
  const silentBed = { ...timeline, music: null };
  const output = path.join(outDir, 'promo-no-music.mp4');
  exports.push(await mixExport({ serveUrl, composition, timeline: silentBed, video, output }));
  const note = path.join(outDir, 'SOUND.md');
  await writeNote(note, { timeline, exports });
  for (const made of exports) console.log(path.join(outDir, made.name), JSON.stringify(made));
  console.log(note);
}
