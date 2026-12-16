import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { easeOut, tween } from '../scenes/look.js';
import { cameraAt, through } from '../timeline/camera.js';
import { RIPPLE_FRAMES, RIPPLE_RADIUS } from '../timeline/pieces/taps.js';

// A ripple where each finger landed, on the frame it lands. It moves with the
// phone but stays one size.
export const TapLayer = ({ timeline }) => {
  const frame = useCurrentFrame();
  const view = cameraAt(timeline.zooms, frame);
  return (
    <AbsoluteFill>
      {timeline.taps
        .filter((tap) => frame >= tap.frame && frame < tap.frame + RIPPLE_FRAMES)
        .map((tap) => (
          <Ripple key={tap.frame} age={frame - tap.frame} {...through(view, tap)} />
        ))}
    </AbsoluteFill>
  );
};

// White with a dark edge, so it shows on the app's dark sheet and on its white
// buttons alike.
const Ripple = ({ age, x, y }) => (
  <div
    style={{
      position: 'absolute',
      left: x - RIPPLE_RADIUS,
      top: y - RIPPLE_RADIUS,
      width: RIPPLE_RADIUS * 2,
      height: RIPPLE_RADIUS * 2,
      boxSizing: 'border-box',
      borderRadius: '50%',
      border: '5px solid #fff',
      background: 'rgba(150, 150, 160, 0.4)',
      boxShadow: '0 0 0 3px rgba(0, 0, 0, 0.45), inset 0 0 0 3px rgba(0, 0, 0, 0.3)',
      scale: String(tween(age, [0, RIPPLE_FRAMES], [0.45, 1], easeOut)),
      opacity: tween(age, [RIPPLE_FRAMES / 2, RIPPLE_FRAMES], [1, 0]),
    }}
  />
);
