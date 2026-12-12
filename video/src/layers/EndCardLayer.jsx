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

// The content ends above y 1130, leaving the captions the band under it.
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
    <Rise delay={6}>
      <div style={{ marginTop: 32, fontSize: 52, lineHeight: 1.3, fontWeight: 500, letterSpacing: '-0.01em', color: colour.ink2 }}>
        Free for students in Singapore
      </div>
    </Rise>
    <Rise delay={9} from={0.96}>
      <div style={{ marginTop: 64, padding: '32px 64px', borderRadius: 999, background: colour.ink, color: colour.canvas, fontSize: 48, lineHeight: 1.2, fontWeight: 600, letterSpacing: '-0.01em' }}>
        Try it without signing up
      </div>
    </Rise>
  </AbsoluteFill>
);

export const EndCardLayer = ({ timeline }) => {
  const beat = timeline.beats.find((b) => b.shot === 'end-card');
  if (!beat) return null;
  return (
    <Sequence name="end card" from={beat.startFrame} durationInFrames={beat.endFrame - beat.startFrame}>
      <EndCard />
    </Sequence>
  );
};
