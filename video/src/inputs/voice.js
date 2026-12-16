import { staticFile } from 'remotion';
import script from '../../script.json';

// The voice manifest `npm run voice` writes, or null while the script names no voice.
export const loadVoice = async () => {
  if (!script.voice) return null;
  const response = await fetch(staticFile('generated/voice/manifest.json'));
  if (!response.ok) throw new Error('no voice manifest: run npm run voice');
  return response.json();
};
