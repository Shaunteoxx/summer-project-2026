// The two files to post, promo-master.mp4 and promo-no-music.mp4, each at
// TikTok's loudness, and the sound note beside them.
import { renderMedia } from '@remotion/renderer';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
  const master = path.join(outDir, 'promo-master.mp4');
  const exports = [];
  // With no track picked there is no master, and an earlier render's must not stay.
  await rm(master, { force: true });
  if (timeline.music) exports.push(await mixExport({ serveUrl, composition, timeline, video, output: master }));
  else console.log('no master: script.json names no music yet (npm run music:preview renders one per track)');
  const silentBed = { ...timeline, music: null };
  const output = path.join(outDir, 'promo-no-music.mp4');
  exports.push(await mixExport({ serveUrl, composition, timeline: silentBed, video, output }));
  const note = path.join(outDir, 'SOUND.md');
  await writeNote(note, { timeline, exports });
  for (const made of exports) console.log(path.join(outDir, made.name), JSON.stringify(made));
  console.log(note);
}
