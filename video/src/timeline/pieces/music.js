// The shortlisted tracks. rmsDb, beatSeconds, firstBeat and fromSeconds are
// measured by scripts/music/analyze.py on the downloaded files: the usual level
// while playing, the beat grid (checked against the kicks), and where the intro
// is over.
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
    rmsDb: -13.5,
    beatSeconds: 0.49163,
    firstBeat: 0.063,
    fromSeconds: 1,
  }),
  track('1168', 'Coffee or Tea', 'Michael Ramir C.', 'https://mixkit.co/free-stock-music/electronica/', {
    rmsDb: -19.4,
    beatSeconds: 0.57173,
    firstBeat: 0.198,
    fromSeconds: 9,
  }),
  track('834', "It's Love", 'Michael Ramir C.', 'https://mixkit.co/free-stock-music/corporate-music/', {
    rmsDb: -14.9,
    beatSeconds: 0.5457,
    firstBeat: 0.032,
    fromSeconds: 39,
    licenceChecked: '2026-12-14',
  }),
];

// The effects measure about -29 dBFS RMS against the voice (which plays as it
// was recorded), and the music sits 12 dB under them.
const BED_RMS_DB = -41;
const DUCK_DB = 10;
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

export function music({ script }, { fps, beats, cues, durationInFrames }) {
  if (script.music === null || script.music === undefined) return { music: null };
  const chosen = TRACKS.find((t) => t.id === script.music);
  if (!chosen) {
    const ids = TRACKS.map((t) => t.id).join(', ');
    throw new Error(`the script's music ${JSON.stringify(script.music)} is not one of the shortlisted tracks: ${ids}`);
  }
  // The big cuts are the ones that get a whoosh.
  const cuts = cues.filter((cue) => cue.type === 'whoosh').map((cue) => cue.frame / fps);
  const startSeconds = startFor(chosen, cuts, fps);
  return {
    music: {
      id: chosen.id,
      file: `generated/music/${chosen.id}.mp3`,
      gainDb: BED_RMS_DB - chosen.rmsDb,
      duckDb: DUCK_DB,
      ducks: beats.flatMap((beat) => (beat.voice ? [[beat.voice.startFrame, beat.voice.endFrame]] : [])),
      startSeconds,
      cutErrorsMs: cuts.map((cut) => Math.round(offBeat(chosen, startSeconds, cut) * 1000)),
      durationInFrames,
    },
  };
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
