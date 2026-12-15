import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { colour, FONT, tween } from '../scenes/look.js';

const ENTER = 10; // frames, the app's 340 ms sheet duration
const TRAVEL = 18; // px, the app's 6 px rise at the video's 3x density

const Rise = ({ delay, from = 1, children }) => {
  const frame = useCurrentFrame();
  const span = [delay, delay + ENTER];
  return (
    <div style={{ opacity: tween(frame, span, [0, 1]), translate: `0px ${tween(frame, span, [TRAVEL, 0])}px`, scale: String(tween(frame, span, [from, 1])) }}>
      {children}
    </div>
  );
};

// The content ends above y 850 (SCENE_BOX), leaving the Buddy and the captions
// the room under it.
const EndCard = () => (
  <AbsoluteFill style={{ background: colour.canvas, fontFamily: FONT, alignItems: 'center', textAlign: 'center', paddingTop: 300 }}>
    <Rise delay={0} from={0.94}>
      {/* The app's own icon file, copied from frontend/public/icons/. */}
      <Img src={staticFile('icon-512.png')} style={{ width: 360, height: 360, display: 'block', filter: 'drop-shadow(0 0 1px rgb(255 255 255 / 0.28)) drop-shadow(0 32px 56px rgb(0 0 0 / 0.5))' }} />
    </Rise>
    <Rise delay={3}>
      <div style={{ marginTop: 64, fontSize: 116, lineHeight: 1.05, fontWeight: 600, letterSpacing: '-0.035em', color: colour.ink }}>
        Broke No More
      </div>
    </Rise>
  </AbsoluteFill>
);

export const EndCardLayer = ({ timeline }) => {
  const beat = timeline.beats.find((b) => b.shot === 'end-card');
  if (!beat) return null;
  return (
    <Sequence name="end card" from={beat.showFrom} durationInFrames={beat.showTo - beat.showFrom}>
      <EndCard />
    </Sequence>
  );
};
