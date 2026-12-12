// The shots drawn as recordings of the app; hook and end card are drawn in code.
const APP_SHOTS = ['home-d', 'log-kopi', 'home-d1'];

// Each app beat's clip and its in and out points. `from` and `to` (exclusive)
// are frames of the clip: the beat plays from `from`, one clip frame per video
// frame, and holds frame `to - 1` once it gets there.
//
// Where neighbouring beats share a shot, the clip's movement belongs to the last
// of them (the one that talks about it); the earlier ones hold its first frame,
// so the video never runs the same moment twice.
export function shots({ shots: manifests }, { beats, fps }) {
  if (!manifests) return { shots: [] };
  const placed = beats.flatMap((beat, index) => {
    if (!APP_SHOTS.includes(beat.shot)) return [];
    const manifest = manifests[beat.shot];
    if (!manifest) throw new Error(`beat "${beat.id}" has no recording of its shot "${beat.shot}"`);
    const length = beat.endFrame - beat.startFrame;
    const holds = beats[index + 1]?.shot === beat.shot;
    if (!holds && length < manifest.mustShowFrames) {
      const seconds = (frames) => (frames / fps).toFixed(2);
      throw new Error(
        `beat "${beat.id}" is ${seconds(length)} s, too short for shot "${beat.shot}", ` +
          `which needs ${seconds(manifest.mustShowFrames)} s`
      );
    }
    const to = holds ? 1 : Math.min(length, manifest.durationInFrames);
    const { startFrame, endFrame } = beat;
    return [{ beatId: beat.id, shot: beat.shot, clip: manifest.clip, startFrame, endFrame, from: 0, to }];
  });
  return { shots: placed };
}
