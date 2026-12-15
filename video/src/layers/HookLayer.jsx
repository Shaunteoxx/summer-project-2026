import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { FlipCalendar, LANDED } from '../scenes/FlipCalendar.jsx';
import { GlitchAmount } from '../scenes/GlitchAmount.jsx';
import { colour, FONT, tween } from '../scenes/look.js';

// The content ends above y 850 (SCENE_BOX), leaving the Buddy and the captions
// the room under it.
const FIT = 0.66;

const Hook = ({ length }) => {
  const frame = useCurrentFrame();
  // A slow push in once the 20th has landed, so the shot never sits still.
  const push = tween(frame, [LANDED, length], [1, 1.05], (t) => t);
  return (
    <AbsoluteFill style={{ background: colour.canvas, fontFamily: FONT }}>
      <AbsoluteFill style={{ alignItems: 'center', paddingTop: 270, scale: String(push), transformOrigin: '50% 35%' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 64, scale: String(FIT), transformOrigin: 'top' }}>
          <FlipCalendar />
          <GlitchAmount />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const HookLayer = ({ timeline }) => {
  const beat = timeline.beats.find((b) => b.shot === 'hook');
  if (!beat) return null;
  const length = beat.showTo - beat.showFrom;
  return (
    <Sequence name="hook scene" from={beat.showFrom} durationInFrames={length}>
      <Hook length={length} />
    </Sequence>
  );
};
