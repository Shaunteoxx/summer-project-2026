// The shortlisted tracks. rmsDb, beatSeconds, firstBeat and fromSeconds are
// measured by scripts/music/analyze.py on the downloaded files: the RMS level of
// the 30 s after the intro (the same measure as a voice line's, so the two can be
// compared), the beat grid (checked against the kicks), and where the intro is over.
const track = (id, title, artist, page, measured) => ({
  id,
  title,
  artist,
  page,
  url: `https://assets.mixkit.co/music/${id}/${id}.mp3`,
  ...measured,
});

export const TRACKS = [
  track('130', 'Tech House vibes', 'Alejandro Magaña (A. M.)', 'https://mixkit.co/free-stock-music/electronica/', {
    rmsDb: -11.1,
    beatSeconds: 0.49163,
    firstBeat: 0.063,
    fromSeconds: 1,
  }),
  track('1168', 'Coffee or Tea', 'Michael Ramir C.', 'https://mixkit.co/free-stock-music/electronica/', {
    rmsDb: -16.9,
    beatSeconds: 0.57173,
    firstBeat: 0.198,
    fromSeconds: 9,
  }),
  track('834', "It's Love", 'Michael Ramir C.', 'https://mixkit.co/free-stock-music/corporate-music/', {
    rmsDb: -11.3,
    beatSeconds: 0.5457,
    firstBeat: 0.032,
    fromSeconds: 39,
    licenceChecked: '2026-12-15',
  }),
];

// The levels to choose between: how far under the voice the music sits during
// lines. While the script picks none, every one is rendered.
export const MUSIC_LEVELS = [8, 11, 14];
const PREVIEW_LEVEL = 11;
const DUCK_DB = 4;
// Between lines the music may come up this far over its level under them, no more (v2-26).
const MAX_RISE_DB = 2;
// The render plays a mono voice line in both stereo channels, each 3 dB under
// the file's own level. The stereo music plays as it is.
const VOICE_IN_STEREO_DB = -3;
// The render rounds every volume to 1/97, too coarse for volumes as small as the
// music's, so it plays a copy of the track this much quieter, at a higher volume.
export const COPY_TRIM_DB = -10;
export const quietCopy = (file) => file.replace(/\.mp3$/, '-quiet.wav');
// The dip is complete when a line starts, and comes back more slowly after it.
const ATTACK_FRAMES = 6;
const RELEASE_FRAMES = 15;
const FADE_OUT_FRAMES = 18;

// How far a cut is from the nearest beat when the video starts `start` s into the track.
const offBeat = ({ beatSeconds, firstBeat }, start, cut) => {
  const beats = (start + cut - firstBeat) / beatSeconds;
  return Math.abs(beats - Math.round(beats)) * beatSeconds;
};

// The cuts are fixed by the voice, so the music's start moves instead: the whole
// frame (all a render can trim by) in the 8 beats after the intro with the least
// total error.
function startFor(chosen, cuts, fps) {
  const total = (frame) => cuts.reduce((sum, cut) => sum + offBeat(chosen, frame / fps, cut), 0);
  const first = Math.ceil(chosen.fromSeconds * fps);
  let best = first;
  for (let frame = first; frame <= first + 8 * chosen.beatSeconds * fps; frame += 1) {
    if (total(frame) < total(best)) best = frame;
  }
  return best / fps;
}

// The voice's level over all the lines together, weighted by their length, so one
// quiet line doesn't pull the music down under it.
function voiceDb(voice, beats) {
  let energy = 0;
  let seconds = 0;
  for (const { id } of beats) {
    const line = voice.lines[id];
    if (!Number.isFinite(line.levelDb)) throw new Error(`beat "${id}" has a voice line with no level: run npm run voice`);
    energy += line.seconds * 10 ** (line.levelDb / 10);
    seconds += line.seconds;
  }
  return 10 * Math.log10(energy / seconds) + VOICE_IN_STEREO_DB;
}

// `masters` are the files to make with music; `music` is what Studio plays.
export function music({ script, voice }, { fps, beats, cues, durationInFrames }) {
  const none = { music: null, masters: [] };
  if (script.music === null || script.music === undefined) return none;
  const chosen = TRACKS.find((t) => t.id === script.music);
  if (!chosen) {
    const ids = TRACKS.map((t) => t.id).join(', ');
    throw new Error(`the script's music ${JSON.stringify(script.music)} is not one of the shortlisted tracks: ${ids}`);
  }
  // With no voice there is nothing to set the music's level by.
  if (!voice) return none;
  const spoken = voiceDb(voice, beats);
  // The big cuts are the ones that get a whoosh.
  const cuts = cues.filter((cue) => cue.type === 'whoosh').map((cue) => cue.frame / fps);
  const startSeconds = startFor(chosen, cuts, fps);
  const at = (level) => ({
    id: chosen.id,
    file: `generated/music/${chosen.id}.mp3`,
    // The level between lines: during them it dips to `level` under the voice.
    gainDb: spoken - level + DUCK_DB - chosen.rmsDb,
    duckDb: DUCK_DB,
    ducks: beats.map((beat) => [beat.voice.startFrame, beat.voice.endFrame]),
    startSeconds,
    cutErrorsMs: cuts.map((cut) => Math.round(offBeat(chosen, startSeconds, cut) * 1000)),
    durationInFrames,
  });
  const picked = script.musicLevel ?? null;
  checkRise(at(picked ?? PREVIEW_LEVEL), beats);
  // Between lines is the loudest the music gets, and a volume can't pass 1.
  if (at(Math.min(picked ?? Infinity, ...MUSIC_LEVELS)).gainDb > COPY_TRIM_DB) {
    throw new Error(`the voice (${spoken.toFixed(1)} dBFS) is too loud for the music to reach its level: lower COPY_TRIM_DB`);
  }
  const masters =
    picked === null
      ? MUSIC_LEVELS.map((level) => ({ name: `promo-master-${level}db.mp4`, music: at(level) }))
      : [{ name: 'promo-master.mp4', music: at(picked) }];
  return { music: at(picked ?? PREVIEW_LEVEL), masters };
}

// A gap long enough for the music to come all the way back up between two lines
// is refused, naming the lines either side of it.
function checkRise(bed, beats) {
  const [first, last] = [bed.ducks[0][0], bed.ducks.at(-1)[1]];
  const under = musicGainDb(bed, first);
  let loudest = first;
  for (let frame = first; frame < last; frame += 1) if (musicGainDb(bed, frame) > musicGainDb(bed, loudest)) loudest = frame;
  const rise = musicGainDb(bed, loudest) - under;
  if (rise <= MAX_RISE_DB + 1e-9) return;
  const after = beats.findLastIndex((beat) => beat.voice.endFrame <= loudest);
  throw new Error(
    `the music would rise ${rise.toFixed(1)} dB between the "${beats[after].id}" and "${beats[after + 1].id}" lines (v2-26 allows ${MAX_RISE_DB}): shorten the gap`,
  );
}

// The music's gain in dB on a video frame.
export function musicGainDb({ gainDb, duckDb, ducks, durationInFrames }, frame) {
  const down = ducks.reduce((deepest, [start, end]) => {
    const into = 1 - (start - frame) / ATTACK_FRAMES;
    const outOf = 1 - (frame - (end - 1)) / RELEASE_FRAMES;
    return Math.max(deepest, Math.min(1, into, outOf));
  }, 0);
  // The fade out waits for the last line, so it never deepens a dip under the voice.
  const fadeFrom = Math.max(durationInFrames - FADE_OUT_FRAMES, ducks.at(-1)?.[1] ?? 0);
  const last = durationInFrames - 1;
  const left = frame < fadeFrom ? 1 : (last - frame) / Math.max(1, last - fadeFrom);
  return gainDb - duckDb * down + 20 * Math.log10(Math.max(0.001, left));
}

// The volume to play the quiet copy at on a video frame.
export const musicVolume = (music, frame) => Math.min(1, 10 ** ((musicGainDb(music, frame) - COPY_TRIM_DB) / 20));
