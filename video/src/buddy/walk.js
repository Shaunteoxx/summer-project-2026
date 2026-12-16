// The walk picked in the prototype (decision v2-19), one stride to 8 drawings.
// Drawings 2 and 6 are the footfalls, with the legs widest apart.
export const STRIDE = 8;
// The notes jump out of the pocket a drawing after each footfall, and settle.
const LIFT = [8, 0, 0, 18, 8, 0, 0, 18];

const STILL = { swing: 0, bob: 0, squash: 1, fan: 0, each: [0, 0], lift: 0 };

// The pose on a walk's drawing, or standing still for null. Angles in degrees,
// `bob` and `lift` in grid units upwards, `squash` the height left after a step.
export function walkPose(drawing) {
  if (drawing === null) return STILL;
  const a = (2 * Math.PI * (drawing % STRIDE)) / STRIDE;
  const s = Math.abs(Math.sin(a));
  return {
    swing: 34 * Math.sin(a),
    bob: 28 * (1 - s),
    squash: 1 - 0.05 * s,
    // The fan swings behind the stride, and each note again, the back one further.
    fan: 8 * Math.sin(a - 1),
    each: [12 * Math.sin(a - 1.8), -7 * Math.sin(a - 0.9)],
    lift: LIFT[drawing % STRIDE],
  };
}
