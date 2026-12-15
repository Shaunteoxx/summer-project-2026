import { AbsoluteFill, Freeze, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { cameraAt, tiltAt } from '../timeline/camera.js';
import { dropAt } from '../timeline/pieces/drop.js';
import { BEZEL, SCREEN } from './phone.js';

// The recorded app in a plain phone frame: no notch, buttons or logo, so it
// borrows nobody's. The canvas behind it is Promo's.
export const ShotLayer = ({ timeline }) => (
  <Camera zooms={timeline.zooms} tilts={timeline.tilts}>
    {onPhoneShots(timeline).map((shot, index) => (
      <Sequence key={`${shot.beatId} ${shot.shot}`} from={shot.startFrame} durationInFrames={shot.endFrame - shot.startFrame}>
        <Phone enters={index === 0}>
          <Clip {...shot} />
          {timeline.drops
            .filter((drop) => drop.beatId === shot.beatId && drop.shot === shot.shot)
            .map((drop) => (
              <DroppedRow key={drop.beatId} drop={drop} clip={shot} />
            ))}
        </Phone>
      </Sequence>
    ))}
  </Camera>
);

// The shots shown on the phone: a card takes the phone's place for its own.
const onPhoneShots = ({ shots, cards }) =>
  shots.filter((shot) => !cards.some((card) => card.beatId === shot.beatId && card.shot === shot.shot));

// Zooms and pans the phone as the timeline says.
const Camera = ({ zooms, tilts, children }) => {
  const frame = useCurrentFrame();
  const { scale, x, y } = cameraAt(zooms, frame);
  const tilt = tiltAt(tilts, frame);
  // The tilt turns the whole phone about the middle of its screen, in 3D; it is
  // flat (and so the same as no wrapper) whenever a zoom target is in focus.
  const turn = tilt.x === 0 && tilt.y === 0 ? 'none' : `perspective(1800px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`;
  return (
    <AbsoluteFill style={{ transformOrigin: `540px ${SCREEN.y + SCREEN.height / 2}px`, transform: turn }}>
      <AbsoluteFill style={{ transformOrigin: '0 0', translate: `${x}px ${y}px`, scale: String(scale) }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

// Covers the recorded row with the list's own surface, and drops a crop of that
// row back onto it. Inside the phone, so the camera takes it along.
const DroppedRow = ({ drop, clip }) => {
  const { offset, opacity, shadow } = dropAt(drop, drop.startFrame + useCurrentFrame());
  const k = SCREEN.width / drop.width;
  const { box } = drop;
  const slot = { position: 'absolute', left: box.x * k, top: box.y * k, width: box.width * k, height: box.height * k };
  return (
    <>
      <div style={{ ...slot, background: drop.surface }} />
      <div
        style={{
          ...slot,
          overflow: 'hidden',
          opacity,
          translate: `0px ${-offset * k}px`,
          boxShadow: `0 ${24 * shadow}px ${40 * shadow}px rgba(0, 0, 0, ${0.6 * shadow})`,
        }}
      >
        <div style={{ position: 'absolute', left: -box.x * k, top: -box.y * k, width: drop.width * k, height: drop.height * k }}>
          <Clip {...clip} />
        </div>
      </div>
    </>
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
        <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: SCREEN.radius, overflow: 'hidden' }}>{children}</div>
      </div>
    </AbsoluteFill>
  );
};
