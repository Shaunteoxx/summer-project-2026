import { Html5Audio, staticFile, useVideoConfig } from 'remotion';
import { musicVolume, quietCopy } from '../timeline/pieces/music.js';

export const MusicLayer = ({ timeline }) => {
  const { fps } = useVideoConfig();
  const { music } = timeline;
  if (!music) return null;
  return (
    <Html5Audio
      src={staticFile(quietCopy(music.file))}
      trimBefore={Math.round(music.startSeconds * fps)}
      volume={(frame) => musicVolume(music, frame)}
    />
  );
};
