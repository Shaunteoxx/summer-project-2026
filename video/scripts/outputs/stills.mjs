// One review still from the middle of each beat.
import { renderStill } from '@remotion/renderer';
import { rm } from 'node:fs/promises';
import path from 'node:path';

export default async function stills({ serveUrl, composition, outDir }) {
  const dir = path.join(outDir, 'stills');
  await rm(dir, { recursive: true, force: true });
  for (const [index, beat] of composition.props.timeline.beats.entries()) {
    const output = path.join(dir, `${String(index + 1).padStart(2, '0')}-${beat.id}.png`);
    await renderStill({ serveUrl, composition, frame: Math.floor((beat.startFrame + beat.endFrame) / 2), output });
    console.log(output);
  }
}
