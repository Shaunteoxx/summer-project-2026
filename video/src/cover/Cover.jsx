import { AbsoluteFill } from 'remotion';
import { Buddy } from '../buddy/Buddy.jsx';
import { colour, FONT } from '../scenes/look.js';
import { COVER_BOXES } from './cover.js';

const Box = ({ at, style, children }) => (
  <div
    style={{
      position: 'absolute',
      ...at,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      textAlign: 'center',
      ...style,
    }}
  >
    {children}
  </div>
);

export const Cover = ({ content }) => {
  if (!content) return null;
  const { question, figure, label } = content;
  // Geist's tabular digits are about 0.62 em wide: a longer figure shrinks to fit.
  const figureSize = Math.min(260, Math.floor(COVER_BOXES.figure.width / (0.6 * figure.length)));
  return (
    <AbsoluteFill style={{ background: colour.canvas, fontFamily: FONT, fontWeight: 600 }}>
      <Box at={COVER_BOXES.question} style={{ fontSize: 112, lineHeight: 1.15, letterSpacing: '-0.03em', color: colour.ink }}>
        {question}
      </Box>
      <Box
        at={COVER_BOXES.figure}
        style={{ fontSize: figureSize, lineHeight: 1, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', color: colour.positive }}
      >
        {figure}
      </Box>
      <Box at={COVER_BOXES.label} style={{ fontSize: 68, fontWeight: 500, color: colour.positive }}>
        {label}
      </Box>
      <Box at={COVER_BOXES.buddy}>
        <Buddy mouth={0.6} />
      </Box>
    </AbsoluteFill>
  );
};
