// Downloads the shortlisted Mixkit tracks into public/generated/music/, which git
// ignores: the Mixkit licence allows them in a video, not handed on by themselves.
import { execFile } from 'node:child_process';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { COPY_TRIM_DB, quietCopy, TRACKS } from '../../src/timeline/pieces/music.js';

const hasBytes = (file) => stat(file).then((s) => s.size > 0, () => false);

async function download({ title, url }, file, fetch) {
  const refuse = (why) => new Error(`could not download "${title}" from ${url}: ${why}`);
  const response = await fetch(url);
  if (!response.ok) throw refuse(`the server answered ${response.status}`);
  const type = response.headers.get('content-type') ?? '';
  if (type && !/^(audio\/|application\/octet-stream)/.test(type)) throw refuse(`it sent ${type}, not audio`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0) throw refuse('the file is empty');
  // Written aside first, so a broken run leaves no half a track behind.
  const part = `${file}.part`;
  try {
    await writeFile(part, bytes);
    await rename(part, file);
  } finally {
    await rm(part, { force: true });
  }
}

export async function fetchMusic({ tracks = TRACKS, dir, fetch = globalThis.fetch }) {
  await mkdir(dir, { recursive: true });
  for (const track of tracks) {
    const file = path.join(dir, `${track.id}.mp3`);
    if (await hasBytes(file)) continue;
    await download(track, file, fetch);
  }
}

// The copy of each track the video plays (see COPY_TRIM_DB).
export async function quietCopies({ tracks = TRACKS, dir }) {
  for (const track of tracks) {
    const file = path.join(dir, `${track.id}.mp3`);
    await promisify(execFile)('ffmpeg', ['-y', '-v', 'error', '-i', file, '-af', `volume=${COPY_TRIM_DB}dB`, quietCopy(file)]);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/generated/music');
  await fetchMusic({ dir });
  await quietCopies({ dir });
  for (const track of TRACKS) console.log(path.join(dir, `${track.id}.mp3`), `"${track.title}" by ${track.artist}`);
}
