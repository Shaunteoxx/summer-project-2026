import { Composition } from 'remotion';
import script from '../script.json';
import { loadShots } from './inputs/shots.js';
import { loadVoice } from './inputs/voice.js';
import { Promo } from './Promo.jsx';
import { buildTimeline, FPS } from './timeline/buildTimeline.js';

const calculateMetadata = async () => {
  const timeline = buildTimeline({ script, voice: await loadVoice(), shots: await loadShots() });
  return { durationInFrames: timeline.durationInFrames, props: { timeline } };
};

export const Root = () => (
  <Composition
    id="Promo"
    component={Promo}
    width={1080}
    height={1920}
    fps={FPS}
    durationInFrames={1}
    defaultProps={{ timeline: null }}
    calculateMetadata={calculateMetadata}
  />
);
