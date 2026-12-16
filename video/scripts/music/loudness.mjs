// Brings a video's sound to TikTok's loudness, measured on the MP4 itself: AAC
// moves the peaks, so what ffmpeg measures before encoding doesn't count.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TARGET_LUFS = -14;
const MAX_TRUE_PEAK = -1.5;

export function parseEbur128(output) {
  const summary = output.slice(output.lastIndexOf('Summary:'));
  const lufs = summary.match(/I:\s+(-?[\d.]+) LUFS/);
  const peak = summary.match(/Peak:\s+(-?[\d.]+) dBFS/);
  if (!output.includes('Summary:') || !lufs || !peak) throw new Error('ffmpeg reported no loudness summary');
  return { lufs: Number(lufs[1]), truePeak: Number(peak[1]) };
}

// The settings for another pass, or null once the export is on target.
export function nextPass({ gainDb, ceilingDb }, { lufs, truePeak }) {
  const short = TARGET_LUFS - lufs;
  const loud = Math.abs(short) <= 0.5;
  const over = truePeak - MAX_TRUE_PEAK;
  if (loud && over <= 0) return null;
  const tidy = (db) => Math.round(db * 10) / 10;
  return { gainDb: loud ? gainDb : tidy(gainDb + short), ceilingDb: over > 0 ? tidy(ceilingDb - over - 0.2) : ceilingDb };
}

export async function measure(file, { mono = false } = {}) {
  const args = ['-hide_banner', '-nostats', '-i', file, ...(mono ? ['-ac', '1'] : []), '-vn', '-af', 'ebur128=peak=true'];
  const { stderr } = await run('ffmpeg', [...args, '-f', 'null', '-'], { maxBuffer: 1 << 25 });
  return parseEbur128(stderr);
}

// `video`'s picture with `audio` as its sound, written to `output` and measured,
// with a gain and a limiter adjusted until it is on target. The limiter works at
// 4x the sample rate, so it catches the peaks between samples.
export async function exportAtTarget({ video, audio, output }) {
  let settings = { gainDb: 0, ceilingDb: -2.5 };
  for (let pass = 1; pass <= 10; pass += 1) {
    const limit = (10 ** (settings.ceilingDb / 20)).toFixed(4);
    const filter =
      `volume=${settings.gainDb}dB,aresample=192000,` +
      `alimiter=limit=${limit}:level=false:attack=2:release=60,aresample=48000`;
    await run('ffmpeg', [
      ...['-y', '-v', 'error', '-i', video, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy'],
      ...['-af', filter, '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', output],
    ]);
    const measured = await measure(output);
    const next = nextPass(settings, measured);
    if (!next) return { ...measured, mono: await measure(output, { mono: true }), passes: pass, ...settings };
    settings = next;
  }
  throw new Error(`${output} is still off -14 LUFS or over -1.5 dBTP after 10 passes`);
}
