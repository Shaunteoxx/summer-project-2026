import { random, useCurrentFrame } from 'remotion';
import { LANDED } from './FlipCalendar.jsx';
import { colour } from './look.js';

// Only question marks: a scrambling digit would put a figure on screen that the
// app never calculated.
const TEXT = '$???';

// Horizontal bands of the text, each torn sideways on its own.
const BANDS = [
  'inset(0 -20% 66% -20%)',
  'inset(34% -20% 32% -20%)',
  'inset(68% -20% 0 -20%)',
];

// Loud at the start and as the 20th lands, then short uneven bursts, however
// long the beat runs.
const strength = (frame) => {
  if (frame < 16) return 1;
  if (frame >= LANDED && frame < LANDED + 9) return 1;
  const since = (frame - LANDED) % 41;
  return frame > LANDED && (since > 22 && since < 29) ? 0.7 : 0;
};

export const GlitchAmount = () => {
  const frame = useCurrentFrame();
  const amount = strength(frame);
  // Holds each tear for two frames so it survives the platform's re-encode.
  const step = Math.floor(frame / 2);
  const offset = (key, reach) => (random(`${key}-${step}`) - 0.5) * 2 * reach * amount;
  const layer = { position: 'absolute', inset: 0, textAlign: 'center' };

  return (
    <div style={{ position: 'relative', width: 800, height: 240, fontSize: 240, lineHeight: 1, fontWeight: 600, letterSpacing: '-0.02em' }}>
      {amount > 0 ? (
        <>
          <div style={{ ...layer, color: colour.ink3, opacity: 0.55, translate: `${offset('ghost-a', 44)}px ${offset('ghost-a-y', 10)}px` }}>{TEXT}</div>
          <div style={{ ...layer, color: colour.ink2, opacity: 0.4, translate: `${offset('ghost-b', 44)}px ${offset('ghost-b-y', 10)}px` }}>{TEXT}</div>
        </>
      ) : null}
      {/* Whole while calm: the band edges show as faint seams. */}
      {(amount > 0 ? BANDS : ['none']).map((clipPath, band) => (
        <div key={clipPath} style={{ ...layer, color: colour.ink, clipPath, translate: `${offset(`band-${band}`, 34)}px 0px` }}>
          {TEXT}
        </div>
      ))}
    </div>
  );
};
