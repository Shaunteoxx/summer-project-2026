import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { iconSvg } from '../../../frontend/scripts/icon-art.mjs';
import { END_TITLE_BOX, iconTile, titleWords } from '../timeline/endCard.js';
import { CLOSE_WIDTH } from '../timeline/pieces/actions.js';
import { colour, FONT, tween } from '../scenes/look.js';

const ENTER = 10; // frames, the app's 340 ms sheet duration
const TRAVEL = 18; // px, the app's 6 px rise at the video's 3x density

// The app's icon tile as it draws it, without the wallet: the Buddy lands in
// it and is the wallet.
const EMPTY_TILE = iconSvg({ shape: 'squircle' }).replace(/<g filter="url\(#lift\)">.*<\/g><\/g><\/g><\/svg>$/s, '</g></svg>');

const Rise = ({ delay, from = 1, style, children }) => {
  const frame = useCurrentFrame();
  const span = [delay, delay + ENTER];
  return (
    <div style={{ ...style, opacity: tween(frame, span, [0, 1]), translate: `0px ${tween(frame, span, [TRAVEL, 0])}px`, scale: String(tween(frame, span, [from, 1])) }}>
      {children}
    </div>
  );
};

// Only the title and the icon's tile: the title comes in a word at a time as the
// voice says it, and the Buddy lands in the tile, which shows no wallet of its
// own until it does.
const EndCard = ({ words, from }) => {
  const tile = iconTile(CLOSE_WIDTH);
  return (
    <AbsoluteFill style={{ background: colour.canvas, fontFamily: FONT, textAlign: 'center' }}>
      <div style={{ position: 'absolute', left: END_TITLE_BOX.left, width: END_TITLE_BOX.right - END_TITLE_BOX.left, top: END_TITLE_BOX.top, fontSize: 116, lineHeight: 1.05, fontWeight: 600, letterSpacing: '-0.035em', color: colour.ink }}>
        {words.map((word, i) => (
          <Rise key={word.startFrame} delay={word.startFrame - from} style={{ display: 'inline-block', marginLeft: i ? '0.26em' : 0 }}>
            {word.text}
          </Rise>
        ))}
      </div>
      <Rise delay={0} from={0.94} style={{ position: 'absolute', left: tile.left, top: tile.top, width: tile.size, height: tile.size }}>
        <div
          style={{ width: '100%', height: '100%', filter: 'drop-shadow(0 0 1px rgb(255 255 255 / 0.28)) drop-shadow(0 32px 56px rgb(0 0 0 / 0.5))' }}
          dangerouslySetInnerHTML={{ __html: EMPTY_TILE.replace('<svg ', '<svg width="100%" height="100%" ') }}
        />
      </Rise>
    </AbsoluteFill>
  );
};

export const EndCardLayer = ({ timeline }) => {
  const beat = timeline.beats.find((b) => b.shot === 'end-card');
  if (!beat) return null;
  return (
    <Sequence name="end card" from={beat.showFrom} durationInFrames={beat.showTo - beat.showFrom}>
      <EndCard words={titleWords(timeline)} from={beat.showFrom} />
    </Sequence>
  );
};
