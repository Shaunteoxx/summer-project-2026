import { AbsoluteFill, Freeze, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { cameraAt } from '../timeline/camera.js';
import { BEZEL, SCREEN } from './phone.js';

// The recorded app in a plain phone frame: no notch, buttons or logo, so it
// borrows nobody's. The canvas behind it is Promo's.
export const ShotLayer = ({ timeline }) => (
  <Camera zooms={timeline.zooms}>
    {onPhoneShots(timeline).map((shot, index) => (
      <Sequence key={`${shot.beatId} ${shot.shot}`} from={shot.startFrame} durationInFrames={shot.endFrame - shot.startFrame}>
        <Phone enters={index === 0}>
          <Clip {...shot} />
        </Phone>
      </Sequence>
    ))}
  </Camera>
);

// The shots shown on the phone: a card takes the phone's place for its own.
const onPhoneShots = ({ shots, cards }) =>
  shots.filter((shot) => !cards.some((card) => card.beatId === shot.beatId && card.shot === shot.shot));

// Zooms and pans the phone as the timeline says.
const Camera = ({ zooms, children }) => {
  const { scale, x, y } = cameraAt(zooms, useCurrentFrame());
  return (
    <AbsoluteFill style={{ transformOrigin: '0 0', translate: `${x}px ${y}px`, scale: String(scale) }}>
      {children}
    </AbsoluteFill>
  );
};

// Plays clip frames `from` up to `to` at `rate`, then holds the last of them.
export const Clip = ({ clip, from, to, rate }) => {
  const frame = useCurrentFrame();
  return (
    <Freeze frame={Math.min(from + Math.floor(frame * rate + 1e-6), to - 1)}>
      <OffthreadVideo src={staticFile(clip)} muted style={{ width: '100%', height: '100%', display: 'block' }} />
    </Freeze>
  );
};

// The first time, the phone rises into place on a spring with no bounce.
export const Phone = ({ enters, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const arrived = enters ? spring({ frame, fps, config: { damping: 200 }, durationInFrames: 14 }) : 1;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          // The bezel goes around the screen: SCREEN is the app's own rect, which
          // the camera and the ripples are worked out from.
          boxSizing: 'content-box',
          left: SCREEN.x - BEZEL,
          top: SCREEN.y - BEZEL,
          width: SCREEN.width,
          height: SCREEN.height,
          padding: BEZEL,
          borderRadius: SCREEN.radius + BEZEL,
          background: 'hsl(240 4% 17%)',
          boxShadow: 'inset 0 0 0 2px hsl(240 4% 30%), 0 40px 90px rgba(0, 0, 0, 0.55)',
          translate: `0px ${interpolate(arrived, [0, 1], [260, 0])}px`,
          opacity: arrived,
        }}
      >
        <div style={{ width: '100%', height: '100%', borderRadius: SCREEN.radius, overflow: 'hidden' }}>{children}</div>
      </div>
    </AbsoluteFill>
  );
};
