// The D+1 recording's named moments, as clip frames: the frame from before the
// app's own animation, held for the video's count-up, and the streak's roll with
// its badge. They serve beats that aren't next to each other.
export const d1Segments = ({ durationInFrames, actionFrames }) => ({
  countUp: { from: 0, to: 1, actionFrames: 0 },
  badge: { from: 0, to: durationInFrames, actionFrames },
});
