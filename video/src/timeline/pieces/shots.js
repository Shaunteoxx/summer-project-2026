// The shots drawn as recordings of the app; the rest are drawn in code.
export const APP_SHOTS = ['home-d', 'log-kopi', 'home-d1'];

// How far an app action may run into the next beat, and how much faster it may
// play once that is not enough.
const OVERLAP_SECONDS = 1;
const MAX_RATE = 1.5;

// The part of a clip a beat plays: a named segment, or the whole recording.
function partOf(manifest, beat) {
  if (!beat.segment) return { from: 0, to: manifest.durationInFrames, actionFrames: manifest.actionFrames };
  const segment = manifest.segments?.[beat.segment];
  if (!segment) {
    throw new Error(`beat "${beat.id}": shot "${beat.shot}" has no segment "${beat.segment}": run npm run record`);
  }
  return segment;
}

// The video frame, counted from the shot's start, that clip frame `frame` first shows on.
export const videoFrameOf = ({ from, rate }, frame) => Math.ceil((frame - from) / rate - 1e-6);

// Each beat's own visuals (`showFrom` up to `showTo`), and each app beat's clip.
//
// An app action starts with its beat, or when the one before it ends. It may run
// up to 1 s into the next beat, whose visuals wait for it; past that it plays at
// the lowest rate that fits. `from` and `to` (exclusive) are frames of the clip:
// it plays from `from` at `rate` clip frames per video frame, and holds `to - 1`.
export function shots({ shots: manifests }, { beats, fps }) {
  const overlap = OVERLAP_SECONDS * fps;
  const placed = [];
  let free = 0;
  const shown = beats.map((beat, index) => {
    const showFrom = Math.max(beat.startFrame, free);
    let showTo = beat.endFrame;
    if (manifests && APP_SHOTS.includes(beat.shot)) {
      const manifest = manifests[beat.shot];
      if (!manifest) throw new Error(`beat "${beat.id}" has no recording of its shot "${beat.shot}"`);
      const part = partOf(manifest, beat);
      const next = beats[index + 1];
      const room = beat.endFrame - showFrom + (next ? Math.min(overlap, next.endFrame - next.startFrame) : 0);
      const action = part.actionFrames;
      if (!(action >= 0)) throw new Error(`shot "${beat.shot}" records no action length: run npm run record`);
      if (action > room * MAX_RATE) {
        const seconds = (frames) => (frames / fps).toFixed(2);
        throw new Error(
          `beat "${beat.id}": its app action of ${seconds(action)} s needs more than ${MAX_RATE}× to fit the ${seconds(room)} s it has`
        );
      }
      const rate = Math.max(1, action / room);
      showTo = Math.max(beat.endFrame, showFrom + Math.ceil(action / rate - 1e-6));
      const to = Math.min(part.to, part.from + Math.ceil((showTo - showFrom) * rate - 1e-6));
      const { id: beatId, shot, segment } = beat;
      placed.push({ beatId, shot, segment, clip: manifest.clip, startFrame: showFrom, endFrame: showTo, from: part.from, to, rate });
    }
    free = showTo;
    return { ...beat, showFrom, showTo };
  });
  return { beats: shown, shots: placed };
}
