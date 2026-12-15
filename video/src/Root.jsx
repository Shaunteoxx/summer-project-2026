import { Composition, Still } from 'remotion';
import { Cover } from './cover/Cover.jsx';
import { coverContent } from './cover/cover.js';
import script from '../script.json';
import { loadNotifications } from './inputs/notifications.js';
import { loadShots } from './inputs/shots.js';
import { loadVoice } from './inputs/voice.js';
import { Promo } from './Promo.jsx';
import { buildTimeline, FPS } from './timeline/buildTimeline.js';

const calculateMetadata = async () => {
  const inputs = { script, voice: await loadVoice(), shots: await loadShots(), notifications: await loadNotifications() };
  const timeline = buildTimeline(inputs);
  return { durationInFrames: timeline.durationInFrames, props: { timeline } };
};

const coverMetadata = async () => ({ props: { content: coverContent(await loadShots()) } });

export const Root = () => (
  <>
    <Still id="Cover" component={Cover} width={1080} height={1920} defaultProps={{ content: null }} calculateMetadata={coverMetadata} />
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
  </>
);
