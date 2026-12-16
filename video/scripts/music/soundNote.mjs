// The note that goes with the render: every sound and the music, with where each
// came from and under what licence, and what the exports measured.

// A sound's row in public/sfx/LICENSES.md: | file | category | seconds | author | source |
function sound(licences, file) {
  const name = file.replace(/^sfx\//, '');
  const cells = licences.split('\n').map((line) => line.split('|').map((c) => c.trim()));
  const row = cells.find((c) => c[1] === name);
  if (!row) throw new Error(`the sound "${name}" has no licence in public/sfx/LICENSES.md`);
  const source = row[5].match(/\((.+)\)/)?.[1] ?? row[5];
  return `- ${name}: ${row[4].split(' via ')[0].split(',')[0]}, CC0 1.0, ${source}`;
}

export function soundNote({ licences, cues, track, music, exports }) {
  const sounds = [...new Set(cues.map((c) => c.file))].map((file) => sound(licences, file));
  const rechecked = track?.licenceChecked
    ? `Licence page (https://mixkit.co/license/#musicFree) rechecked on ${track.licenceChecked}.`
    : 'Licence page NOT YET RECHECKED for the final export: https://mixkit.co/license/#musicFree';
  const musicLines = track
    ? [
        `- "${track.title}" by ${track.artist}, Mixkit #${track.id}, ${track.page}`,
        '- Mixkit Stock Music Free License: social media video posts and online ads allowed, no credit asked for. Not to be registered on any rights management service (so no Content ID). Not for CDs/DVDs, TV/radio, video games or remixes.',
        `- ${rechecked}`,
        `- Starts ${music.startSeconds.toFixed(3)} s into the track. Cut-to-beat error: ${music.cutErrorsMs.map((ms) => `${ms} ms`).join(', ')}.`,
      ]
    : ['- None: the script names no track yet.'];
  const numbers = ({ name, lufs, truePeak, mono }) =>
    `- ${name}: ${lufs} LUFS integrated, ${truePeak} dBTP; mono downmix ${mono.lufs} LUFS, ${mono.truePeak} dBTP`;
  return [
    '# Sound',
    '',
    '## Music',
    ...musicLines,
    '',
    '## Sound effects',
    ...sounds,
    '',
    '## Voice',
    '- Kokoro (af_heart), generated on this Mac; Kokoro-82M is Apache 2.0.',
    '',
    '## Measured on the exported MP4s (target -14 LUFS ±1, true peak at or below -1.5 dBTP)',
    ...exports.map(numbers),
    '',
  ].join('\n');
}
