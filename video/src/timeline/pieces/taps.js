import { onPhone } from '../camera.js';

// How long a tap's ripple lasts, and how far it and the tapped button reach.
export const RIPPLE_FRAMES = 12;
export const RIPPLE_RADIUS = 56;

// One ripple per tap the recorder logged, at the video frame the clip shows it.
// x and y are on the phone at rest; the camera moves them with the phone.
export function taps({ shots: manifests }, { shots }) {
  const placed = shots.flatMap(({ beatId, shot, startFrame, from, to }) =>
    (manifests[shot].taps ?? [])
      .filter((tap) => tap.frame >= from && tap.frame < to)
      .map((tap) => ({ beatId, target: tap.target, frame: startFrame + tap.frame - from, ...onPhone(manifests[shot], tap) }))
  );
  return { taps: placed };
}
