import { checkScript } from './checkScript.js';
import { FPS } from './fps.js';
import { beats } from './pieces/beats.js';
import { shots } from './pieces/shots.js';
import { zooms } from './pieces/zooms.js';
import { taps } from './pieces/taps.js';
import { banners } from './pieces/banners.js';
import { countUp } from './pieces/countUp.js';
import { buddy } from './pieces/buddy.js';
import { cards } from './pieces/cards.js';
import { flyingCards } from './pieces/flyingCards.js';
import { kinetic } from './pieces/kinetic.js';
import { tilt } from './pieces/tilt.js';
import { drop } from './pieces/drop.js';
import { captions } from './pieces/captions.js';
import { cues } from './pieces/cues.js';
import { music } from './pieces/music.js';

export { FPS };

// Each piece owns one concern: it gets the inputs and the timeline so far, and
// returns the keys it adds.
const PIECES = [beats, shots, zooms, tilt, cards, flyingCards, drop, taps, countUp, banners, captions, buddy, kinetic, cues, music];

export function buildTimeline(inputs) {
  checkScript(inputs.script);
  return PIECES.reduce((timeline, piece) => ({ ...timeline, ...piece(inputs, timeline) }), { fps: FPS });
}
