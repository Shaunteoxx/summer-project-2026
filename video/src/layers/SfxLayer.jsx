import { Html5Audio, Sequence, staticFile } from 'remotion';

export const SfxLayer = ({ timeline }) =>
  timeline.cues.map(({ type, startFrame, durationInFrames, file, gainDb }) => (
    <Sequence key={`${type}-${startFrame}`} name={type} from={startFrame} durationInFrames={durationInFrames} layout="none">
      <Html5Audio src={staticFile(file)} volume={10 ** (gainDb / 20)} />
    </Sequence>
  ));
