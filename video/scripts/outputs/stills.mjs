// Review stills of the key moments, and the cover with them.
import { renderStill } from '@remotion/renderer';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { reviewFrames } from '../../src/review/reviewFrames.js';

export default async function stills({ serveUrl, composition, outDir }) {
  const dir = path.join(outDir, 'stills');
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const { name, frame } of reviewFrames(composition.props.timeline)) {
    const output = path.join(dir, `${name}.png`);
    await renderStill({ serveUrl, composition, frame, output });
    console.log(output);
  }
  // cover.mjs runs before this one (name order).
  const cover = path.join(dir, '07-cover.png');
  await copyFile(path.join(outDir, 'cover.png'), cover);
  console.log(cover);
}
