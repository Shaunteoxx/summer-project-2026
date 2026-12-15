import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { hudFrame } from '../timeline/hud.js';
import { colour, tween } from '../scenes/look.js';

// The thin frame round the safe area: lines in the app's muted ink, drawn on over
// the first frames and breathing very slightly after, with no words or figures.
const DRAW = 18;

export const HudLayer = ({ timeline }) => {
  const frame = useCurrentFrame();
  const { lines } = hudFrame();
  const drawn = tween(frame, [0, DRAW], [0, 1]);
  // The ticks pulse one at a time, a slow chase round the corners.
  const ticks = lines.filter((l) => l.kind === 'tick');
  const lit = Math.floor(frame / 24) % 4;
  return (
    <AbsoluteFill style={{ opacity: tween(frame, [timeline.durationInFrames - 10, timeline.durationInFrames], [1, 0]) }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0 }}>
        {lines.map((l, i) => {
          const tick = l.kind === 'tick';
          const corner = tick ? Math.floor(ticks.indexOf(l) / 2) % 4 : -1;
          const glow = tick && corner === lit ? 1 : 0;
          return (
            <line
              key={i}
              x1={l.x1}
              y1={l.y1}
              x2={l.x1 + (l.x2 - l.x1) * drawn}
              y2={l.y1 + (l.y2 - l.y1) * drawn}
              stroke={tick ? colour.ink3 : colour.hairlineStrong}
              strokeWidth={tick ? 3 : 1.5}
              strokeLinecap="round"
              opacity={tick ? 0.55 + glow * 0.4 : 0.8}
            />
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
