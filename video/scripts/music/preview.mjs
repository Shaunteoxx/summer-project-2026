// One preview master per shortlisted track, to pick the music by ear:
// out/music/preview-<id>.mp4, over the picture `npm run render` made.
import { bundle } from '@remotion/bundler';
import { ensureBrowser, selectComposition } from '@remotion/renderer';
import { access, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import script from '../../script.json' with { type: 'json' };
import { music, TRACKS } from '../../src/timeline/pieces/music.js';
import { mixExport, writeNote } from '../outputs/mix.mjs';
import { fetchMusic, quietCopies } from './fetch.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const video = path.join(root, 'out/promo.mp4');
const outDir = path.join(root, 'out/music');

await access(video).catch(() => {
  throw new Error('no out/promo.mp4 to put the music on: run npm run render first');
});
const musicDir = path.join(root, 'public/generated/music');
await fetchMusic({ dir: musicDir });
await quietCopies({ dir: musicDir });
await mkdir(outDir, { recursive: true });
await ensureBrowser();
const serveUrl = await bundle({ entryPoint: path.join(root, 'src/index.js'), publicDir: path.join(root, 'public') });
const composition = await selectComposition({ serveUrl, id: 'Promo' });
const { timeline } = composition.props;
const voice = JSON.parse(await readFile(path.join(root, 'public/generated/voice/manifest.json'), 'utf8'));

for (const track of TRACKS) {
  const withTrack = { ...timeline, ...music({ script: { ...script, music: track.id }, voice }, timeline) };
  const output = path.join(outDir, `preview-${track.id}.mp4`);
  const made = await mixExport({ serveUrl, composition, timeline: withTrack, video, output });
  await writeNote(path.join(outDir, `SOUND-${track.id}.md`), { timeline: withTrack, exports: [made] });
  console.log(output, `"${track.title}"`, JSON.stringify({ ...made, ...withTrack.music, ducks: undefined }));
}
