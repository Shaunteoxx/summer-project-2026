// Renders out/promo.mp4, then runs every file in scripts/outputs/ in name order.
import { bundle } from '@remotion/bundler';
import { ensureBrowser, renderMedia, selectComposition } from '@remotion/renderer';
import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'out');

await mkdir(outDir, { recursive: true });
await ensureBrowser();
const serveUrl = await bundle({ entryPoint: path.join(root, 'src/index.js'), publicDir: path.join(root, 'public') });
const composition = await selectComposition({ serveUrl, id: 'Promo' });
const video = path.join(outDir, 'promo.mp4');
await renderMedia({
  serveUrl,
  composition,
  codec: 'h264',
  audioCodec: 'aac',
  enforceAudioTrack: true,
  sampleRate: 48000,
  outputLocation: video,
});
console.log(video);

const outputsDir = path.join(root, 'scripts/outputs');
for (const file of (await readdir(outputsDir)).filter((f) => f.endsWith('.mjs')).sort()) {
  const { default: write } = await import(path.join(outputsDir, file));
  await write({ serveUrl, composition, video, outDir }).catch((error) => {
    throw new Error(`scripts/outputs/${file} failed: ${error.message}`, { cause: error });
  });
}
