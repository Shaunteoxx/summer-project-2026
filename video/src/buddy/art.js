// The Buddy on the app icon's 1024 grid. The wallet, its tab, snap and notes are
// the icon's own (frontend/scripts/icon-art.mjs); test/buddyIcon.test.js fails
// if either changes alone.
export const WHITE = ['#FFFFFF', '#E9E9E6'];
export const GREEN = ['#5CE0AE', '#2BB985'];
export const GREEN_PALE = '#9DEBC9';
export const TAB_INK = '#1C1D20';

export const BODY = { x: 206, y: 418, w: 612, h: 392, r: 96 };
export const TAB = { x: 608, y: 550, w: 244, h: 128, r: 40 };
export const SNAP = { cx: 713, cy: 614, r: 26 };
export const NOTE = { w: 470, h: 260, r: 26 };
export const NOTES = [
  { cx: 496, cy: 350, rot: -11, pale: true },
  { cx: 530, cy: 366, rot: -2, pale: false },
];

// What the wallet doesn't have: limbs a step greyer than the body, and shoes
// (and hands) lighter, so they read against the dark canvas.
export const LIMB = '#D3D3CE';
export const SHOE = '#F4F4F1';

// The arms: where each leaves the body, how long it is, and the angle it holds
// for each gesture, in degrees off straight down (positive is to the right).
export const ARMS = {
  left: { from: [222, 650], length: 150, bend: -30 },
  right: { from: [800, 720], length: 140, bend: 30 },
};
export const GESTURES = {
  rest: { left: -38, right: 34 },
  // Both hands up and out, to take the cup overhead.
  catch: { left: -150, right: 150 },
  throw: { left: -110, right: 60 },
  up: { left: -150, right: 150 },
  // Up at what the beat is about, on its left or its right.
  pointLeft: { left: -130, right: 34 },
  pointRight: { left: -38, right: 130 },
  // The bell held up, on the screen's side of it.
  ring: { left: -38, right: 140 },
};
// A waving arm reaches further, to clear the wallet.
export const WAVE_LENGTH = 190;
// The bell's tilt on each drawing of a ring, in degrees about the hand.
export const BELL_SWING = [-30, 28, -22, 16, -8, 0];

// The box around the Buddy standing still: hands to the sides, the back note on
// top and the shoes underneath.
export const REST_BOX = { x: 96, y: 177, width: 816, height: 791 };

// Where the middle of something balanced on its notes is on the canvas, for a
// pose standing at (x, y): `size` across.
export function overhead({ x, y, width }, size) {
  return { x, y: y - (width * REST_BOX.height) / REST_BOX.width - size * 0.25 };
}

// Where an arm leaves the body on the canvas, for a pose standing at (x, y).
export function shoulderOf({ x, y, width }, side) {
  const [sx, sy] = ARMS[side].from;
  const unit = width / REST_BOX.width;
  return { x: x + (sx - REST_BOX.x - REST_BOX.width / 2) * unit, y: y - (REST_BOX.y + REST_BOX.height - sy) * unit };
}
