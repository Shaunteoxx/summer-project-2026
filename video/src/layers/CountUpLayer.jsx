import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { colour, FONT, tween } from '../scenes/look.js';
import { countAt } from '../timeline/pieces/countUp.js';

// The app's dark-theme --positive: green, because the gain is money kept.
const KEPT = 'hsl(157 60% 55%)';

// D's daily budget counting up to D+1's over the dimmed phone, then the gain.
// Everything sits above the captions.
export const CountUpLayer = ({ timeline }) => {
  const frame = useCurrentFrame();
  const { countUp } = timeline;
  if (!countUp || frame < countUp.startFrame || frame >= countUp.endFrame) return null;
  const { startFrame, endFrame, gainFrame, gainText } = countUp;
  const shown = tween(frame, [startFrame, startFrame + 8], [0, 1]) * tween(frame, [endFrame - 5, endFrame], [1, 0]);
  return (
    <AbsoluteFill style={{ opacity: shown, fontFamily: FONT, fontVariantNumeric: 'tabular-nums', textAlign: 'center' }}>
      {/* Home stays there behind, too soft to read against the figures. */}
      <AbsoluteFill style={{ backgroundColor: 'hsla(240, 4%, 9%, 0.86)', backdropFilter: 'blur(18px)' }} />
      <div style={{ position: 'absolute', top: 500, width: '100%' }}>
        <div style={{ fontSize: 56, fontWeight: 500, color: colour.ink2 }}>Your daily budget</div>
        <div style={{ fontSize: 210, fontWeight: 600, color: colour.ink, lineHeight: 1.3, letterSpacing: '-0.02em' }}>
          {countAt(countUp, frame)}
        </div>
        <div
          style={{
            fontSize: 110,
            fontWeight: 600,
            color: KEPT,
            opacity: tween(frame, [gainFrame, gainFrame + 6], [0, 1]),
            scale: String(tween(frame, [gainFrame, gainFrame + 8], [0.9, 1])),
          }}
        >
          {gainText}
        </div>
      </div>
    </AbsoluteFill>
  );
};
