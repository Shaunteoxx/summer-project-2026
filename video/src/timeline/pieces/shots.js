// The shots drawn as recordings of the app; the rest are drawn in code.
export const APP_SHOTS = ['home-d', 'log-kopi', 'home-d1', 'period-sheet', 'phone-plan', 'friends'];

// A shot whose beat first plays a segment of another recording. `holdSeconds`
// is how long the shot itself, a still, stays up to be read.
const OPENS_ON = { friends: { shot: 'home-d1', segment: 'badge', holdSeconds: 1 } };

// How far an app action may run into the next beat, and how much faster it may
// play once that is not enough.
const OVERLAP_SECONDS = 1;
const MAX_RATE = 1.5;

// The part of a clip a beat plays: a named segment, or the whole recording.
function partOf(manifests, beatId, { shot, segment }) {
  const manifest = manifests[shot];
  if (!manifest) throw new Error(`beat "${beatId}" has no recording of its shot "${shot}"`);
  const whole = { from: 0, to: manifest.durationInFrames, actionFrames: manifest.actionFrames };
  const part = segment ? manifest.segments?.[segment] : whole;
  if (!part) throw new Error(`beat "${beatId}": shot "${shot}" has no segment "${segment}": run npm run record`);
  if (!(part.actionFrames >= 0)) throw new Error(`shot "${shot}" records no action length: run npm run record`);
  return { ...part, shot, segment, clip: manifest.clip };
}

// The clips a beat plays, in turn.
function partsOf(manifests, beat, fps) {
  const own = partOf(manifests, beat.id, beat);
  const opening = OPENS_ON[beat.shot];
  if (!opening) return [own];
  const held = Math.max(own.actionFrames, Math.round(opening.holdSeconds * fps));
  return [partOf(manifests, beat.id, opening), { ...own, actionFrames: held }];
}

// The video frame, counted from the shot's start, that clip frame `frame` first shows on.
export const videoFrameOf = ({ from, rate }, frame) => Math.ceil((frame - from) / rate - 1e-6);

// Each beat's own visuals (`showFrom` up to `showTo`), and each app beat's clips.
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
      const parts = partsOf(manifests, beat, fps);
      const next = beats[index + 1];
      const room = beat.endFrame - showFrom + (next ? Math.min(overlap, next.endFrame - next.startFrame) : 0);
      const action = parts.reduce((sum, part) => sum + part.actionFrames, 0);
      if (action > room * MAX_RATE) {
        const seconds = (frames) => (frames / fps).toFixed(2);
        throw new Error(
          `beat "${beat.id}": its app action of ${seconds(action)} s needs more than ${MAX_RATE}× to fit the ${seconds(room)} s it has`
        );
      }
      const rate = Math.max(1, action / room);
      const framesOf = (actionFrames) => Math.ceil(actionFrames / rate - 1e-6);
      showTo = Math.max(beat.endFrame, showFrom + framesOf(action));
      let startFrame = showFrom;
      parts.forEach((part, i) => {
        const endFrame = i === parts.length - 1 ? showTo : startFrame + framesOf(part.actionFrames);
        const to = Math.min(part.to, part.from + Math.ceil((endFrame - startFrame) * rate - 1e-6));
        const { shot, segment, clip, from } = part;
        placed.push({ beatId: beat.id, shot, segment, clip, startFrame, endFrame, from, to, rate });
        startFrame = endFrame;
      });
    }
    free = showTo;
    return { ...beat, showFrom, showTo };
  });
  return { beats: shown, shots: placed };
}
