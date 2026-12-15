import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { REST_BOX } from '../buddy/art.js';
import { Buddy } from '../buddy/Buddy.jsx';

// The Buddy where the track puts it: `x` is its middle and `y` its feet.
export const BuddyLayer = ({ timeline }) => {
  const pose = timeline.buddy[useCurrentFrame()];
  if (!pose) return null;
  const { x, y, width, bounce, ...drawn } = pose;
  const height = (width * REST_BOX.height) / REST_BOX.width;
  // The bounce in the drawing's own units.
  const lift = (bounce * REST_BOX.width) / width;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: x - width / 2, top: y - height, width, height }}>
        <Buddy {...drawn} lift={lift} />
      </div>
    </AbsoluteFill>
  );
};
