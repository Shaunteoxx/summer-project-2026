import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { flyingAt } from '../timeline/pieces/flyingCards.js';
import { Clip } from './ShotLayer.jsx';

// A crop of the recorded screen that lifts off it, flies and lands again.
export const FlyingCardLayer = ({ timeline }) =>
  timeline.flyingCards.map((card) => (
    <Sequence key={`${card.beatId} ${card.shot}`} from={card.startFrame} durationInFrames={card.endFrame - card.startFrame}>
      <Flying card={card} />
    </Sequence>
  ));

const Flying = ({ card }) => {
  const frame = useCurrentFrame();
  const { source, natural, clip, from, to, rate } = card;
  const at = flyingAt(card, card.startFrame + frame);
  const k = at.width / source.width;
  // Lifted as far as it is from where it started and where it lands.
  const lift = Math.min(1, Math.abs(at.top - card.path[0].top) / 200, Math.abs(at.top - card.path.at(-1).top) / 200);
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          left: at.left,
          top: at.top,
          width: at.width,
          height: at.height,
          overflow: 'hidden',
          borderRadius: 14 * k,
          rotate: `${at.turn}deg`,
          boxShadow: `0 0 0 2px hsl(240 4% 30%), 0 ${30 * lift}px ${70 * lift}px rgba(0, 0, 0, 0.55)`,
        }}
      >
        <div style={{ position: 'absolute', left: -source.x * k, top: -source.y * k, width: natural.width * k, height: natural.height * k }}>
          <Clip clip={clip} from={from} to={to} rate={rate} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
