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

// The box around the Buddy standing still: hands to the sides, the back note on
// top and the shoes underneath.
export const REST_BOX = { x: 96, y: 177, width: 816, height: 791 };
