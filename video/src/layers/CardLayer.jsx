import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { tween } from '../scenes/look.js';
import { Clip } from './ShotLayer.jsx';

// A part of a recording, enlarged on the canvas where the phone was.
export const CardLayer = ({ timeline }) =>
  timeline.cards.map((card) => (
    <Sequence key={`${card.beatId} ${card.shot}`} from={card.startFrame} durationInFrames={card.endFrame - card.startFrame}>
      <Card {...card} />
    </Sequence>
  ));

const Card = ({ clip, from, to, rate, natural, source, at }) => {
  const frame = useCurrentFrame();
  const k = at.width / source.width;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          ...at,
          overflow: 'hidden',
          borderRadius: 32,
          boxShadow: '0 0 0 2px hsl(240 4% 30%), 0 40px 90px rgba(0, 0, 0, 0.55)',
          scale: String(tween(frame, [0, 10], [0.92, 1])),
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: -source.x * k,
            top: -source.y * k,
            width: natural.width * k,
            height: natural.height * k,
          }}
        >
          <Clip clip={clip} from={from} to={to} rate={rate} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
