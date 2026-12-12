import { checkScript } from './checkScript.js';
import { beats } from './pieces/beats.js';
import { shots } from './pieces/shots.js';
import { zooms } from './pieces/zooms.js';
import { taps } from './pieces/taps.js';
import { countUp } from './pieces/countUp.js';
import { captions } from './pieces/captions.js';
import { cues } from './pieces/cues.js';
import { music } from './pieces/music.js';

export const FPS = 30;

// Each piece owns one concern: it gets the inputs and the timeline so far, and
// returns the keys it adds.
const PIECES = [beats, shots, zooms, taps, countUp, captions, cues, music];

export function buildTimeline(inputs) {
  checkScript(inputs.script, FPS);
  return PIECES.reduce((timeline, piece) => ({ ...timeline, ...piece(inputs, timeline) }), { fps: FPS });
}
