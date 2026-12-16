// The end card's layout: the title, and under it the icon's tile, which the
// Buddy lands in. Sized so the Buddy, at its close-up width, is the icon's
// wallet to the pixel.
import { REST_BOX } from '../buddy/art.js';

// How the app's icon places its wallet on the tile (frontend/scripts/icon-art.mjs:
// SCALE and the wallet's nudge); test/ending.test.js fails if either changes alone.
export const ICON_SCALE = 0.94;
export const ICON_NUDGE = [-8.5, -6.4];
const GRID = 1024;
// The Buddy's drawing, in grid units, is centred on 504 and stands on 968.
const BUDDY_CENTRE = REST_BOX.x + REST_BOX.width / 2;
const BUDDY_FEET = REST_BOX.y + REST_BOX.height;

export const END_TITLE_BOX = { left: 108, right: 972, top: 430, bottom: 552 };
const GAP = 70;

// The tile, in canvas pixels, whose wallet is `width` px across.
export function iconTile(width) {
  const size = (width * GRID) / (REST_BOX.width * ICON_SCALE);
  return { size, left: (1080 - size) / 2, top: END_TITLE_BOX.bottom + GAP };
}

// Where the Buddy stands, as the pose says it, to be the tile's wallet.
export function iconSpot(width) {
  const tile = iconTile(width);
  const to = (grid, nudge) => ((GRID / 2 + nudge * ICON_SCALE + (grid - GRID / 2) * ICON_SCALE) * tile.size) / GRID;
  return { x: tile.left + to(BUDDY_CENTRE, ICON_NUDGE[0]), y: tile.top + to(BUDDY_FEET, ICON_NUDGE[1]), width };
}

// The title's words and the frames the voice says them on, without the line's
// full stop.
export function titleWords({ beats, captions }) {
  const end = beats.find((b) => b.shot === 'end-card');
  if (!end) return [];
  return captions
    .filter((page) => page.beatId === end.id)
    .flatMap((page) => page.words)
    .map((word) => ({ ...word, text: word.text.replace(/[.,!?…]+$/, '') }));
}
