// One clip: the screen's frames with their capture times, re-timed to a
// constant 30 fps and encoded to H.264.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { retime } from './retime.js';
import { VIEW } from './chrome.mjs';

export function capture(chrome) {
  const frames = [];
  return {
    frames,
    onFrame({ data, metadata, sessionId }) {
      frames.push({ time: metadata.timestamp, data: Buffer.from(data, 'base64') });
      chrome.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    },
    start: () =>
      chrome.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 95,
        maxWidth: VIEW.width * VIEW.scale,
        maxHeight: VIEW.height * VIEW.scale,
        everyNthFrame: 1,
      }),
    stop: () => chrome.send('Page.stopScreencast'),
  };
}

// `start` is the clip's first moment in the captures' clock (epoch seconds).
export async function encode(captured, { start, durationInFrames, fps, file }) {
  const order = retime(captured.map((f) => f.time), { start, frames: durationInFrames, fps });
  const ffmpeg = spawn(
    'ffmpeg',
    [
      ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-'],
      // JPEG is full-range BT.601; say so, so the video keeps the app's colours.
      ['-vf', 'scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p'],
      ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
      ['-c:v', 'libx264', '-crf', '14', '-preset', 'slow', '-movflags', '+faststart', file],
    ].flat(),
    { stdio: ['pipe', 'inherit', 'inherit'] }
  );
  const done = once(ffmpeg, 'exit');
  for (const index of order) {
    if (!ffmpeg.stdin.write(captured[index].data)) await once(ffmpeg.stdin, 'drain');
  }
  ffmpeg.stdin.end();
  const [code] = await done;
  if (code !== 0) throw new Error(`ffmpeg exited ${code} writing ${file}`);
}
