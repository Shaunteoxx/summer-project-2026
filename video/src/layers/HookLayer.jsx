import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { FlipCalendar, LANDED } from '../scenes/FlipCalendar.jsx';
import { GlitchAmount } from '../scenes/GlitchAmount.jsx';
import { colour, FONT, tween } from '../scenes/look.js';

// The content ends above y 1130, leaving the captions the band under it.
const Hook = ({ length }) => {
  const frame = useCurrentFrame();
  // A slow push in once the 20th has landed, so the shot never sits still.
  const push = tween(frame, [LANDED, length], [1, 1.05], (t) => t);
  return (
    <AbsoluteFill style={{ background: colour.canvas, fontFamily: FONT }}>
      <AbsoluteFill style={{ alignItems: 'center', paddingTop: 270, gap: 64, scale: String(push), transformOrigin: '50% 35%' }}>
        <FlipCalendar />
        <GlitchAmount />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const HookLayer = ({ timeline }) => {
  const beat = timeline.beats.find((b) => b.shot === 'hook');
  if (!beat) return null;
  const length = beat.endFrame - beat.startFrame;
  return (
    <Sequence name="hook scene" from={beat.startFrame} durationInFrames={length}>
      <Hook length={length} />
    </Sequence>
  );
};
