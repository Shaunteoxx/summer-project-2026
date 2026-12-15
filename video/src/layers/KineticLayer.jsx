import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { colour, FONT, tween } from '../scenes/look.js';

// A key word of the line as big type, letter by letter: each letter springs up
// from below as the word is said, and the word lifts and fades as it ends.
export const KineticLayer = ({ timeline }) =>
  timeline.kinetic.map((word) => (
    <Sequence key={word.beatId} from={word.startFrame} durationInFrames={word.endFrame - word.startFrame}>
      <Word {...word} />
    </Sequence>
  ));

const OUT = 6;

const Word = ({ text, box, size, startFrame, endFrame }) => {
  const frame = useCurrentFrame();
  const length = endFrame - startFrame;
  const out = tween(frame, [length - OUT, length], [0, 1]);
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          left: box.left,
          top: box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          fontFamily: FONT,
          fontWeight: 600,
          fontSize: size,
          lineHeight: 1,
          letterSpacing: '-0.03em',
          whiteSpace: 'pre',
          color: colour.ink,
          textShadow: '0 4px 28px rgba(0, 0, 0, 0.7), 0 1px 3px rgba(0, 0, 0, 0.6)',
          opacity: 1 - out,
          translate: `0px ${-24 * out}px`,
        }}
      >
        {[...text].map((letter, i) => {
          const p = tween(frame, [i * 1.2, i * 1.2 + 8], [0, 1]);
          return (
            <span key={i} style={{ display: 'inline-block', opacity: p, translate: `0px ${(1 - p) * 60}px`, scale: String(0.7 + 0.3 * p) }}>
              {letter}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
