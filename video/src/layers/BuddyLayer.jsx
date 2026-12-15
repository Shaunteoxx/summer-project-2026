import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { REST_BOX } from '../buddy/art.js';
import { Buddy } from '../buddy/Buddy.jsx';
import { KopiCup } from '../buddy/KopiCup.jsx';

const CANVAS_HEIGHT = 1920;

// The Buddy where the track puts it: `x` is its middle and `y` its feet. Below
// `clipBelow` it is hidden, as behind an edge.
export const BuddyLayer = ({ timeline }) => {
  const pose = timeline.buddy[useCurrentFrame()];
  if (!pose) return null;
  const { x, y, width, bounce, clipBelow, air = 0, cup, stretch, ...drawn } = pose;
  const height = (width * REST_BOX.height) / REST_BOX.width;
  // The bounce in the drawing's own units.
  const lift = (bounce * REST_BOX.width) / width;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ clipPath: clipBelow && `inset(0 0 ${CANVAS_HEIGHT - clipBelow}px 0)` }}>
        <div style={{ position: 'absolute', left: x - width / 2, top: y - height, width, height }}>
          <Buddy {...drawn} lift={lift} air={(air * REST_BOX.width) / width} />
        </div>
      </AbsoluteFill>
      {cup && (
        <div style={{ position: 'absolute', left: cup.x - cup.size / 2, top: cup.y - cup.size / 2, width: cup.size, height: cup.size }}>
          <KopiCup />
        </div>
      )}
    </AbsoluteFill>
  );
};
