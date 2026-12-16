import { Html5Audio, Sequence, staticFile } from 'remotion';

export const VoiceLayer = ({ timeline }) =>
  timeline.beats.map(
    ({ id, voice }) =>
      voice && (
        <Sequence key={id} from={voice.startFrame} layout="none">
          <Html5Audio src={staticFile(voice.file)} />
        </Sequence>
      ),
  );
