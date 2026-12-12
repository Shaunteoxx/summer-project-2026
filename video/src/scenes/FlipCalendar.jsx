import { Easing, useCurrentFrame } from 'remotion';
import { colour, tween } from './look.js';

const WIDTH = 560;
const HEADER = 120;
const HALF = 220;

// The run up to the 20th: quick flips, a beat on the 19th, then the landing.
// Each entry turns the page to `day`.
const FLIPS = [
  { day: 17, start: 1, length: 6 },
  { day: 18, start: 7, length: 6 },
  { day: 19, start: 13, length: 6 },
  { day: 20, start: 22, length: 11 },
];
export const LANDED = 33;
const FIRST_DAY = 16;

const Half = ({ day, side, angle = 0 }) => {
  const top = side === 'top';
  return (
    <div
      style={{
        position: 'absolute',
        top: top ? HEADER : HEADER + HALF,
        width: WIDTH,
        height: HALF,
        overflow: 'hidden',
        background: colour.surface,
        borderRadius: top ? 0 : '0 0 48px 48px',
        transformOrigin: top ? '50% 100%' : '50% 0%',
        transform: `perspective(1600px) rotateX(${angle}deg)`,
        // A turning page catches less light the further it tips.
        filter: `brightness(${1 + (Math.abs(angle) / 90) * 0.7})`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: top ? 0 : -HALF,
          width: WIDTH,
          height: HALF * 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 320,
          fontWeight: 600,
          letterSpacing: '-0.04em',
          fontVariantNumeric: 'tabular-nums',
          color: colour.ink,
        }}
      >
        {day}
      </div>
    </div>
  );
};

export const FlipCalendar = () => {
  const frame = useCurrentFrame();
  const index = FLIPS.findLastIndex((flip) => frame >= flip.start);
  const flip = FLIPS[index];
  const from = index > 0 ? FLIPS[index - 1].day : FIRST_DAY;
  const progress = flip ? tween(frame, [flip.start, flip.start + flip.length], [0, 1], Easing.inOut(Easing.sin)) : 0;
  const to = flip ? flip.day : from;
  const turning = progress > 0 && progress < 1;

  return (
    <div style={{ position: 'relative', width: WIDTH, height: HEADER + HALF * 2 }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 48,
          background: colour.surface,
          boxShadow: `0 0 0 2px ${colour.hairlineStrong}, 0 40px 80px rgb(0 0 0 / 0.45)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          width: WIDTH,
          height: HEADER,
          borderRadius: '48px 48px 0 0',
          background: colour.surface2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 44,
          fontWeight: 500,
          letterSpacing: '0.16em',
          color: colour.ink2,
        }}
      >
        JANUARY
      </div>
      {/* At rest the two halves show one day; mid-turn they show the day being
          uncovered above and the day being covered below. */}
      <Half day={progress === 0 ? from : to} side="top" />
      <Half day={progress === 1 ? to : from} side="bottom" />
      {turning && progress < 0.5 ? <Half day={from} side="top" angle={-180 * progress} /> : null}
      {turning && progress >= 0.5 ? <Half day={to} side="bottom" angle={180 * (1 - progress)} /> : null}
      <div style={{ position: 'absolute', top: HEADER + HALF - 2, width: WIDTH, height: 4, background: colour.canvas }} />
    </div>
  );
};
