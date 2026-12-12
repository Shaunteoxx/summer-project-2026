// The captions on screen, as an SRT beside the MP4 to upload with the post.
import { rm, writeFile } from 'node:fs/promises';
import { toSrt } from '../../src/captions/srt.js';

export default async function srt({ composition, video }) {
  const output = video.replace(/\.mp4$/, '.srt');
  const { captions, fps } = composition.props.timeline;
  // A silent render has no captions, and must not leave an earlier render's file.
  await rm(output, { force: true });
  if (captions.length === 0) return;
  await writeFile(output, toSrt(captions, fps));
  console.log(output);
}
