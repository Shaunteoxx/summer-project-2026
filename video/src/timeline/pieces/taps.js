import { onPhone } from '../camera.js';
import { videoFrameOf } from './shots.js';

// How long a tap's ripple lasts, and how far it and the tapped button reach.
export const RIPPLE_FRAMES = 12;
export const RIPPLE_RADIUS = 56;

// One ripple per tap the recorder logged, at the video frame the clip shows it.
// x and y are on the phone at rest; the camera moves them with the phone.
export function taps({ shots: manifests }, { shots }) {
  const placed = shots.flatMap((shot) =>
    (manifests[shot.shot].taps ?? [])
      .filter((tap) => tap.frame >= shot.from && tap.frame < shot.to)
      .map((tap) => ({
        beatId: shot.beatId,
        target: tap.target,
        frame: shot.startFrame + videoFrameOf(shot, tap.frame),
        ...onPhone(manifests[shot.shot], tap),
      }))
  );
  return { taps: placed };
}
