import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { colour, FONT, tween } from '../scenes/look.js';
import { BANNER } from '../timeline/banner.js';
import { Clip, Phone } from './ShotLayer.jsx';

const ENTER = 10; // frames, the app's 340 ms sheet duration
const DROP = 120; // px above its place that a banner starts from

// The phone, still on the last screen it showed, with the banners over it. A
// plain panel of the app's own, not a copy of any phone's.
export const BannerLayer = ({ timeline }) =>
  timeline.beats.map((beat) => {
    const banners = timeline.banners.filter((banner) => banner.beatId === beat.id);
    if (!banners.length) return null;
    const behind = timeline.shots.filter((shot) => shot.startFrame < beat.showFrom).at(-1);
    return (
      <Sequence key={beat.id} name="banners" from={beat.showFrom} durationInFrames={beat.showTo - beat.showFrom}>
        {behind && (
          <Phone>
            <Clip {...behind} from={behind.to - 1} />
          </Phone>
        )}
        <AbsoluteFill>
          <div style={{ position: 'absolute', left: BANNER.left, top: BANNER.top, width: BANNER.width, display: 'flex', flexDirection: 'column', gap: BANNER.gap }}>
            {banners.map((banner, i) => (
              // Each later one comes out from under those already there, not across their words.
              <Banner key={banner.time} {...banner} delay={banner.startFrame - beat.showFrom} depth={banners.length - i} />
            ))}
          </div>
        </AbsoluteFill>
      </Sequence>
    );
  });

const line = ({ fontSize, weight }, color) => ({ fontSize, fontWeight: weight, lineHeight: BANNER.lineHeight, color });

const Banner = ({ title, body, delay, depth }) => {
  const frame = useCurrentFrame();
  const span = [delay, delay + ENTER];
  // Kept in the column before it arrives, so it takes its place from the start.
  return (
    <div
      style={{
        position: 'relative',
        zIndex: depth,
        opacity: tween(frame, span, [0, 1]),
        translate: `0px ${tween(frame, span, [-DROP, 0])}px`,
        scale: String(tween(frame, span, [0.96, 1])),
        padding: BANNER.padding,
        borderRadius: 40,
        background: colour.surface2,
        boxShadow: `inset 0 0 0 2px ${colour.hairlineStrong}, 0 32px 64px rgb(0 0 0 / 0.55)`,
        fontFamily: FONT,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: BANNER.headerSpace }}>
        <Img src={staticFile('icon-512.png')} style={{ width: BANNER.header, height: BANNER.header }} />
        <span style={{ fontSize: 32, fontWeight: 500, color: colour.ink2 }}>Broke No More</span>
      </div>
      <div style={line(BANNER.title, colour.ink)}>{title}</div>
      <div style={line(BANNER.text, colour.ink2)}>{body}</div>
    </div>
  );
};
