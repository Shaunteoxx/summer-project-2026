import { Easing, interpolate } from 'remotion';

export const PEAK = 1.12;
const GROW = 3; // frames, 100 ms

const easeOut = Easing.bezier(0.23, 1, 0.32, 1);

// Only the word being spoken is bigger. It drops back in one frame, so two words
// are never emphasised at once.
export function wordScale(frame, { startFrame, endFrame }) {
  if (frame < startFrame || frame >= endFrame) return 1;
  return interpolate(frame - startFrame + 1, [0, GROW], [1, PEAK], { extrapolateRight: 'clamp', easing: easeOut });
}
