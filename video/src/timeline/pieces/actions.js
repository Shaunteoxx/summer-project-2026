// The Buddy's actions, one drawing at a time (12 a second). An action is given
// its beat and returns { from, at }: the first drawing it takes over on, and the
// pose on its nth drawing from there. A pose is { x, y, width, walking } and
// whatever else src/buddy/ draws; `y` is its feet. It returns null when its beat
// has nothing to act on, and the Buddy stands.
import { overhead, REST_BOX } from '../../buddy/art.js';
import { STAGES } from '../../buddy/hop.js';
import { cameraAt, CAPTION_BAND, SAFE, through } from '../camera.js';

export const DRAWINGS = 12;
export const REST_WIDTH = 320;
// Beside the phone's lower right corner: the captions are below, and the figures
// a zoom centres are all clear of it.
export const REST_SPOT = { x: SAFE.right - REST_WIDTH / 2, y: CAPTION_BAND.top - 5, width: REST_WIDTH };

const PEEK_WIDTH = 520;
// Its eyes and open mouth clear the edge, which is the captions' top.
const PEEK_SPOT = { x: 540, y: CAPTION_BAND.top + 120, width: PEEK_WIDTH, clipBelow: CAPTION_BAND.top };
// How far under its peek it is on the first drawings, coming up.
const RISE = [320, 190, 80, 25];
// And how far on the drawings it ducks back down.
const DUCK = [120, 330];
// Behind the edge at walking size, to hop out from: it changes size unseen.
const HIDDEN_SPOT = { x: 580, y: CAPTION_BAND.top + 300, width: REST_WIDTH };
// Where it lands climbing out of the peek, and walks to the rest spot from.
const OUT_SPOT = { x: 640, y: REST_SPOT.y, width: REST_WIDTH };
const WALK_DRAWINGS = 9;
// Narrower and further right than at rest, so the kopi entry's taps are clear.
const CARD_SPOT = { x: 822, y: 1100, width: 300 };
const KOPI_SPOT = { ...CARD_SPOT, y: REST_SPOT.y };
// High enough to be over the "+" button's ripple.
const APEX = 1010;
const CUP = 96;

export const stand = (spot = REST_SPOT) => ({ ...spot, walking: false });

// The drawing on screen on a video frame.
export const drawingOn = (frame, fps) => Math.floor((frame * DRAWINGS) / fps + 1e-6);
// The first drawing that starts on or after it.
export const drawingFrom = (frame, fps) => Math.ceil((frame * DRAWINGS) / fps - 1e-6);

const mix = (a, b, p) => a + (b - a) * p;
const along = (from, to, p) => ({ x: mix(from.x, to.x, p), y: mix(from.y, to.y, p), width: mix(from.width, to.width, p) });
const staged = (pose, stage) => ({ ...pose, stage, stretch: STAGES[stage].stretch, walking: false });

// The drawings in the air: how far along the way, and how high of the hop.
const AIR = [
  ['launch', 0.2, 0.55],
  ['launch', 0.4, 0.85],
  ['top', 0.55, 1],
  ['fall', 0.75, 0.85],
  ['fall', 0.9, 0.5],
];
export const HOP_DRAWINGS = AIR.length + 3;

// Drawing n of a hop between two spots, `height` above the line between them.
function hop(from, to, height, n, extra = {}) {
  if (n === 0) return staged({ ...from, ...extra }, 'crouch');
  const flight = AIR[n - 1];
  if (!flight) return staged({ ...to, ...extra }, n === AIR.length + 1 ? 'land' : 'settle');
  const [stage, across, up] = flight;
  const ground = along(from, to, across);
  return staged({ ...ground, y: ground.y - height * up, air: height * up, ...extra }, stage);
}

// Peeks over the captions' edge, worried, then ducks, hops out and walks to
// where it will hop onto the phone from, arriving as the hook ends.
function peek({ beat, fps }) {
  const from = drawingFrom(beat.showFrom, fps);
  const length = drawingFrom(beat.showTo, fps) - from;
  const duck = Math.max(RISE.length + 2, length - DUCK.length - HOP_DRAWINGS - WALK_DRAWINGS);
  const out = duck + DUCK.length;
  const clipped = { clipBelow: PEEK_SPOT.clipBelow };
  return {
    from,
    at: (n) => {
      const peeking = { ...PEEK_SPOT, brows: 'worried', walking: false };
      if (n < duck) return { ...peeking, y: PEEK_SPOT.y + (RISE[n] ?? 0) };
      if (n < out) return { ...peeking, y: PEEK_SPOT.y + DUCK[n - duck] };
      if (n < out + HOP_DRAWINGS) return hop(HIDDEN_SPOT, OUT_SPOT, 90, n - out, clipped);
      const walked = (n - out - HOP_DRAWINGS + 1) / WALK_DRAWINGS;
      if (walked > 1) return stand();
      return { ...along(OUT_SPOT, REST_SPOT, walked), ...clipped, walking: true };
    },
  };
}

// Hops up onto the streak card as the phone settles.
function hopOnto({ beat, fps }) {
  const from = drawingFrom(beat.showFrom, fps);
  const takeoff = drawingFrom(beat.showFrom + Math.round(0.33 * fps), fps) - from;
  return {
    from,
    at: (n) => {
      if (n < takeoff) return stand();
      if (n < takeoff + HOP_DRAWINGS) return hop(REST_SPOT, CARD_SPOT, 40, n - takeoff);
      return stand(CARD_SPOT);
    },
  };
}

// The toss, in drawings before (-) and after the one showing the entry's first
// tap, on the "+" button.
const CUP_IN = -9;
const CROUCH = -6;
const CAUGHT = -4;
const THROWN = -2;
// Falls only once that tap's ripple has gone.
const FALL = 6;

// A kopi cup flies in; it jumps, catches it and tosses it down into the phone,
// landing once the first tap has played. It starts ahead of its beat.
function catchAndToss({ beat, fps, timeline }) {
  const tap = timeline.taps.find((t) => t.beatId === beat.id);
  if (!tap) return null;
  const target = through(cameraAt(timeline.zooms, tap.frame), tap);
  const zero = drawingOn(tap.frame, fps);
  const apex = { ...CARD_SPOT, y: APEX };
  // Where it is on the drawing it catches the cup, nearly at the top.
  const caughtAt = { ...CARD_SPOT, y: mix(CARD_SPOT.y, APEX, 0.75) };
  const caught = overhead(caughtAt, CUP);
  const hand = overhead(apex, CUP);
  const cupOn = (n) => {
    // In from high on the right, on a falling arc.
    const fallen = (n - CUP_IN) / (CAUGHT - CUP_IN);
    if (n < CAUGHT) return { cup: { x: mix(SAFE.right - CUP / 2, caught.x, fallen), y: mix(SAFE.top + CUP, caught.y, fallen ** 2), size: CUP } };
    if (n < THROWN) return { cup: { ...(n === CAUGHT ? caught : hand), size: CUP, held: true } };
    if (n > 0) return {};
    const p = (n - THROWN + 1) / (1 - THROWN);
    return { cup: { x: mix(hand.x, target.x, p), y: mix(hand.y, target.y, p * p), size: mix(CUP, CUP / 2, p) } };
  };

  return {
    from: zero + CUP_IN,
    at: (i) => {
      const n = i + CUP_IN;
      const cup = cupOn(n);
      if (n < CROUCH) return { ...stand(CARD_SPOT), ...cup };
      const gesture = n >= THROWN ? 'throw' : 'catch';
      if (n === CROUCH) return staged({ ...CARD_SPOT, gesture, ...cup }, 'crouch');
      if (n <= CAUGHT) {
        const y = n === CAUGHT ? caughtAt.y : mix(CARD_SPOT.y, APEX, 0.35);
        return staged({ ...CARD_SPOT, y, air: CARD_SPOT.y - y, gesture, ...cup }, 'launch');
      }
      if (n < FALL) return staged({ ...apex, air: CARD_SPOT.y - APEX, gesture, ...cup }, 'top');
      if (n < FALL + 2) {
        const y = mix(APEX, KOPI_SPOT.y, n === FALL ? 0.25 : 0.65);
        return staged({ ...KOPI_SPOT, y, air: KOPI_SPOT.y - y }, 'fall');
      }
      if (n < FALL + 4) return staged(KOPI_SPOT, n === FALL + 2 ? 'land' : 'settle');
      return stand(KOPI_SPOT);
    },
  };
}

const JUMP = 70;

// Jumps on the frame the "+$" lands.
function jump({ beat, fps, timeline }) {
  if (timeline.countUp?.beatId !== beat.id) return null;
  const from = drawingFrom(beat.showFrom, fps);
  // Two drawings of crouch, so it leaves the ground on the drawing with the gain.
  const crouch = drawingOn(timeline.countUp.gainFrame, fps) - from - 2;
  return {
    from,
    at: (n) => {
      if (n < crouch) return stand();
      if (n === crouch) return hop(REST_SPOT, REST_SPOT, JUMP, 0);
      if (n < crouch + 1 + HOP_DRAWINGS) return hop(REST_SPOT, REST_SPOT, JUMP, n - crouch - 1, { gesture: 'up' });
      return stand();
    },
  };
}

export const ACTIONS = { peek, hopOnto, catchAndToss, jump };

// The area a pose takes up, feet down.
export const boxOf = ({ x, y, width, clipBelow = Infinity, stretch = [1, 1] }) => {
  const w = width * stretch[0];
  const height = (width * stretch[1] * REST_BOX.height) / REST_BOX.width;
  return { left: x - w / 2, right: x + w / 2, top: y - height, bottom: Math.min(y, clipBelow) };
};
