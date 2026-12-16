// The cover image, rendered from the D shot's figure.
import { renderStill, selectComposition } from '@remotion/renderer';
import path from 'node:path';

export default async function cover({ serveUrl, outDir }) {
  const composition = await selectComposition({ serveUrl, id: 'Cover' });
  const output = path.join(outDir, 'cover.png');
  await renderStill({ serveUrl, composition, output });
  console.log(output);
}
