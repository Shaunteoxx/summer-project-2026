import { Html5Audio, staticFile, useVideoConfig } from 'remotion';
import { musicGainDb } from '../timeline/pieces/music.js';

export const MusicLayer = ({ timeline }) => {
  const { fps } = useVideoConfig();
  const { music } = timeline;
  if (!music) return null;
  return (
    <Html5Audio
      src={staticFile(music.file)}
      trimBefore={Math.round(music.startSeconds * fps)}
      volume={(frame) => Math.min(1, 10 ** (musicGainDb(music, frame) / 20))}
    />
  );
};
