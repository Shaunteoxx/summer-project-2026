// The Buddy's actions, one drawing at a time (12 a second). Each beat has its
// own spot, and the Buddy walks or hops there and keeps reacting. An action is
// given its beat and `prior`, the spot the one before left it on, and returns
// { from, at, spot, done }: the first drawing it takes over on, the pose on its
// nth drawing from there, the spot it leaves it on, and the drawing by which it
// has done what must be seen (so a later action doesn't start before it). A pose is { x, y, width,
// walking } and whatever else src/buddy/ draws; `y` is its feet. It returns null
// when its beat has nothing to act on, and the Buddy only moves to its spot.
import { BELL_SWING, overhead, REST_BOX, shoulderOf } from '../../buddy/art.js';
import { STAGES } from '../../buddy/hop.js';
import { cameraAt, CAPTION_BAND, SAFE, through } from '../camera.js';
import { iconSpot } from '../endCard.js';
import { DRAWINGS, drawingFrom } from '../fps.js';

export { DRAWINGS, drawingFrom };
// Its two sizes, in canvas pixels: on the ground, and close up (the hook's peek,
// the end card's hop).
export const REST_WIDTH = 240;
export const CLOSE_WIDTH = 400;
const GROUND = CAPTION_BAND.top - 5;
const onGround = (x) => ({ x, y: GROUND, width: REST_WIDTH });
const LEFT = SAFE.left + 140;
const RIGHT = SAFE.right - REST_WIDTH / 2;
// Where it stands with nothing recorded to move about for.
export const REST_SPOT = onGround(RIGHT);
// The spot of each beat that has no action of its own, by its shot: they swap
// sides so it has somewhere to walk. Every figure these show ends above it.
export const SPOTS = {
  'period-sheet': onGround(LEFT),
  'phone-plan': onGround(RIGHT),
  banners: onGround(LEFT),
  friends: onGround(RIGHT),
  'end-card': onGround(540),
};

// Its eyes and open mouth clear the edge, which is the captions' top.
// The open mouth reaches grid y 770, and the feet are at 968.
const PEEK_DEPTH = Math.floor(((968 - 770) * CLOSE_WIDTH) / REST_BOX.width);
const PEEK_SPOT = { x: 540, y: CAPTION_BAND.top + PEEK_DEPTH, width: CLOSE_WIDTH, clipBelow: CAPTION_BAND.top };
// How far under its peek it is on the first drawings, coming up.
const RISE = [260, 150, 65, 20];
// And how far on the drawings it ducks back down.
const DUCK = [90, 290];
// Behind the edge at walking size, to hop out from: it changes size unseen.
const HIDDEN_SPOT = { x: 560, y: CAPTION_BAND.top + 240, width: REST_WIDTH };
// Where it lands climbing out of the peek, and walks right from.
const OUT_SPOT = onGround(600);
const WALK_DRAWINGS = 9;
// On the streak card, under the "left to spend today" line.
const CARD_SPOT = { x: 660, y: 1060, width: REST_WIDTH };
// Over the "+" button, high enough to clear its ripple and low enough to stay
// under the "left to spend today" line, which is still in focus as it takes off.
// Then down on the right: the kopi entry's other taps are all to the left of it.
const APEX_SPOT = { x: 820, y: 1035, width: REST_WIDTH };
const KOPI_SPOT = onGround(SAFE.right - REST_WIDTH / 2);
// Under the count-up's figures.
const COUNT_SPOT = onGround(600);
const CUP = 90;

export const stand = (spot = REST_SPOT) => ({ ...spot, walking: false });

// Standing on a spot since drawing 0, it points at what is above it now and then.
const POINT_AFTER = 3;
const POINT_FOR = 6;
const POINT_EVERY = 14;
function react(spot, n) {
  const pointing = n >= POINT_AFTER && (n - POINT_AFTER) % POINT_EVERY < POINT_FOR;
  return pointing ? { ...stand(spot), gesture: spot.x >= 540 ? 'pointLeft' : 'pointRight' } : stand(spot);
}

// The drawing on screen on a video frame.
export const drawingOn = (frame, fps) => Math.floor((frame * DRAWINGS) / fps + 1e-6);

const mix = (a, b, p) => a + (b - a) * p;
const along = (from, to, p) => ({ x: mix(from.x, to.x, p), y: mix(from.y, to.y, p), width: mix(from.width, to.width, p) });
// A squash by the safe area's edge comes in off it for that drawing, so the
// spots can stay close to the edge.
const staged = (pose, stage) => {
  const { stretch } = STAGES[stage];
  const half = (pose.width * stretch[0]) / 2;
  const x = Math.min(Math.max(pose.x, SAFE.left + half), SAFE.right - half);
  return { ...pose, x, stage, stretch, walking: false };
};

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

// As far as one hop takes it, in canvas pixels. Further, it walks.
export const HOP_REACH = 200;
const HOP_OVER = 60;
// A walk covers a step or so a drawing.
const STRIDE_PX = 45;

const distance = (from, to) => Math.hypot(to.x - from.x, to.y - from.y);
const walkDrawings = (away) => Math.min(Math.max(Math.round(away / STRIDE_PX), 4), 12);

// Travels to a spot, then reacts on it.
function travel(from, to, n) {
  const away = distance(from, to);
  if (away === 0) return react(to, n);
  if (away <= HOP_REACH) return n < HOP_DRAWINGS ? hop(from, to, HOP_OVER, n) : react(to, n - HOP_DRAWINGS);
  const drawings = walkDrawings(away);
  if (n >= drawings) return react(to, n - drawings);
  return { ...along(from, to, (n + 1) / drawings), walking: true };
}

// The beats with no action of their own: it moves to their spot.
export function moveTo({ beat, fps, prior }) {
  const spot = SPOTS[beat.shot] ?? REST_SPOT;
  return { from: drawingFrom(beat.showFrom, fps), spot, at: (n) => travel(prior, spot, n) };
}

// Peeks over the captions' edge, worried, then ducks, hops out and walks right,
// arriving as the hook ends.
function peek({ beat, fps }) {
  const from = drawingFrom(beat.showFrom, fps);
  const length = drawingFrom(beat.showTo, fps) - from;
  const duck = Math.max(RISE.length + 2, length - DUCK.length - HOP_DRAWINGS - WALK_DRAWINGS);
  const out = duck + DUCK.length;
  const clipped = { clipBelow: PEEK_SPOT.clipBelow };
  return {
    from,
    spot: REST_SPOT,
    at: (n) => {
      const peeking = { ...PEEK_SPOT, brows: 'worried', walking: false };
      if (n < duck) return { ...peeking, y: PEEK_SPOT.y + (RISE[n] ?? 0) };
      if (n < out) return { ...peeking, y: PEEK_SPOT.y + DUCK[n - duck] };
      if (n < out + HOP_DRAWINGS) return hop(HIDDEN_SPOT, OUT_SPOT, 90, n - out, clipped);
      const walked = (n - out - HOP_DRAWINGS + 1) / WALK_DRAWINGS;
      if (walked > 1) return stand(REST_SPOT);
      return { ...along(OUT_SPOT, REST_SPOT, walked), ...clipped, walking: true };
    },
  };
}

// Hops up onto the streak card as the phone settles.
function hopOnto({ beat, fps, prior }) {
  const from = drawingFrom(beat.showFrom, fps);
  const takeoff = drawingFrom(beat.showFrom + Math.round(0.33 * fps), fps) - from;
  return {
    from,
    spot: CARD_SPOT,
    at: (n) => {
      if (n < takeoff) return stand(prior);
      if (n < takeoff + HOP_DRAWINGS) return hop(prior, CARD_SPOT, 40, n - takeoff);
      return react(CARD_SPOT, n - takeoff - HOP_DRAWINGS);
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

// A kopi cup flies in; it jumps across, catches it and tosses it down into the
// phone, landing once the first tap has played. It starts ahead of its beat.
function catchAndToss({ beat, fps, timeline, prior }) {
  const tap = timeline.taps.find((t) => t.beatId === beat.id);
  if (!tap) return null;
  const target = through(cameraAt(timeline.zooms, tap.frame), tap);
  const zero = drawingOn(tap.frame, fps);
  // It goes across before it goes up, stretched as it is, and catches the cup at
  // the top, clear of the line's right end.
  const rising = { ...along(prior, APEX_SPOT, 0.5), y: prior.y - 5 };
  const hand = overhead(APEX_SPOT, CUP);
  const cupOn = (n) => {
    // In from high on the right, on a falling arc.
    const fallen = (n - CUP_IN) / (CAUGHT - CUP_IN);
    if (n < CAUGHT) return { cup: { x: mix(SAFE.right - CUP / 2, hand.x, fallen), y: mix(SAFE.top + CUP, hand.y, fallen ** 2), size: CUP } };
    if (n < THROWN) return { cup: { ...hand, size: CUP, held: true } };
    if (n > 0) return {};
    const p = (n - THROWN + 1) / (1 - THROWN);
    return { cup: { x: mix(hand.x, target.x, p), y: mix(hand.y, target.y, p * p), size: mix(CUP, CUP / 2, p) } };
  };
  const inAir = (spot, stage, extra) => staged({ ...spot, air: Math.max(prior.y - spot.y, 0), ...extra }, stage);

  return {
    from: zero + CUP_IN,
    spot: KOPI_SPOT,
    at: (i) => {
      const n = i + CUP_IN;
      const cup = cupOn(n);
      if (n < CROUCH) return { ...stand(prior), ...cup };
      const gesture = n >= THROWN ? 'throw' : 'catch';
      if (n === CROUCH) return staged({ ...prior, gesture, ...cup }, 'crouch');
      if (n < CAUGHT) return inAir(rising, 'launch', { gesture, ...cup });
      if (n < FALL) return inAir(APEX_SPOT, 'top', { gesture, ...cup });
      if (n < FALL + 2) return inAir(along(APEX_SPOT, KOPI_SPOT, n === FALL ? 0.25 : 0.65), 'fall');
      if (n < FALL + 4) return staged(KOPI_SPOT, n === FALL + 2 ? 'land' : 'settle');
      return react(KOPI_SPOT, n - FALL - 4);
    },
  };
}

const JUMP = 120;

// Travels under the count-up, then jumps on the frame the "+$" lands.
function jump({ beat, fps, timeline, prior }) {
  if (timeline.countUp?.beatId !== beat.id) return null;
  const from = drawingFrom(beat.showFrom, fps);
  // Two drawings of crouch, so it leaves the ground on the drawing with the gain.
  const crouch = drawingOn(timeline.countUp.gainFrame, fps) - from - 2;
  return {
    from,
    spot: COUNT_SPOT,
    done: from + crouch + 1 + HOP_DRAWINGS,
    at: (n) => {
      if (n < crouch) return travel(prior, COUNT_SPOT, n);
      if (n === crouch) return hop(COUNT_SPOT, COUNT_SPOT, JUMP, 0);
      if (n < crouch + 1 + HOP_DRAWINGS) return hop(COUNT_SPOT, COUNT_SPOT, JUMP, n - crouch - 1, { gesture: 'up' });
      return stand(COUNT_SPOT);
    },
  };
}

// Walks to the banners' spot with a bell held up, and rings it as each one
// drops.
function ringBell({ beat, fps, timeline, prior }) {
  const drops = timeline.banners.filter((banner) => banner.beatId === beat.id);
  if (!drops.length) return null;
  const from = drawingFrom(beat.showFrom, fps);
  const spot = SPOTS.banners;
  const rings = drops.map((banner) => drawingFrom(banner.startFrame, fps) - from);
  return {
    from,
    spot,
    done: from + rings.at(-1) + BELL_SWING.length,
    at: (n) => {
      const struck = rings.findLast((ring) => ring <= n);
      const swing = n - struck < BELL_SWING.length ? n - struck : null;
      return { ...travel(prior, spot, n), gesture: 'ring', bell: { swing, tilt: BELL_SWING[swing] ?? 0 } };
    },
  };
}

// The wave's swing about the line to what it is waving at, in degrees.
const WAVE = [-20, 0, 20, 0];

// Waves at the friend on top of the leaderboard's card, from under it. It walks
// over ahead of the beat, while the screen above it is clear: the beat opens on
// the new badge, with the "left to spend today" line under it, which a walk on
// the ground would cross.
function wave({ beat, fps, timeline, prior, previous }) {
  const card = timeline.cards.find((c) => c.beatId === beat.id);
  if (!card) return null;
  const spot = SPOTS.friends;
  const from = Math.max(drawingFrom(beat.showFrom, fps) - walkDrawings(distance(prior, spot)), previous?.done ?? 0);
  const appears = drawingFrom(card.startFrame, fps) - from;
  const { left, top, width, height } = card.topRow;
  const target = { x: left + width / 2, y: top + height / 2 };
  const side = target.x < spot.x ? 'left' : 'right';
  const shoulder = shoulderOf(spot, side);
  // Off straight down, positive to the right.
  const aim = (Math.atan2(target.x - shoulder.x, target.y - shoulder.y) * 180) / Math.PI;
  return {
    from,
    spot,
    at: (n) => {
      if (n < appears) return travel(prior, spot, n);
      return { ...stand(spot), wave: { side, angle: aim + WAVE[(n - appears) % WAVE.length] } };
    },
  };
}

// How high it hops over the line from its spot to the tile.
const ICON_HOP = 110;
// The drawing it lands on, counted from its crouch.
const LAND = AIR.length + 1;
// How far the limbs and face have pulled in on each drawing from the landing; the
// drawing after the last is the icon art itself.
const PULL = [0.4, 0.8];

// Crouches and hops into the icon's tile on the line's last word, landing as the
// voice finishes, then pulls its limbs and face in until it is the icon art.
function hopIntoIcon({ beat, fps, prior }) {
  const from = drawingFrom(beat.showFrom, fps);
  const spot = iconSpot(CLOSE_WIDTH);
  // With no voice the beat is its maximum, and the card holds the last second.
  const landing = drawingFrom(beat.voice?.endFrame ?? beat.endFrame - fps, fps);
  const crouch = landing - LAND - from;
  return {
    from,
    spot,
    done: from + crouch + LAND + PULL.length,
    at: (n) => {
      const k = n - crouch;
      if (k < 0) return stand(prior);
      if (k <= LAND + PULL.length - 1) return hop(prior, spot, ICON_HOP, Math.min(k, HOP_DRAWINGS - 1), k >= LAND ? { pull: PULL[k - LAND] } : {});
      return { ...stand(spot), pull: 1 };
    },
  };
}

export const ACTIONS = { peek, hopOnto, catchAndToss, jump, ringBell, wave, hopIntoIcon };

// The area a pose takes up, feet down.
export const boxOf = ({ x, y, width, clipBelow = Infinity, stretch = [1, 1], lean = 0 }) => {
  const w = width * stretch[0];
  const height = (width * stretch[1] * REST_BOX.height) / REST_BOX.width;
  // A lean swings its top out to one side.
  const swung = height * Math.sin((lean * Math.PI) / 180);
  return { left: x - w / 2 + Math.min(swung, 0), right: x + w / 2 + Math.max(swung, 0), top: y - height, bottom: Math.min(y, clipBelow) };
};
