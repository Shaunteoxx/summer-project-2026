import { SAFE } from './camera.js';

// The thin frame round the edge, inside the safe area: a hairline along each
// side with a tick at each corner and the middle of each side. Lines only: it
// carries no words and no figures.
const CORNER = 44;
const MID = 18;

export function hudFrame() {
  const { left, right, top, bottom } = SAFE;
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  const line = (kind, x1, y1, x2, y2) => ({ kind, x1, y1, x2, y2 });
  return {
    lines: [
      line('edge', left, top, right, top),
      line('edge', left, bottom, right, bottom),
      line('edge', left, top, left, bottom),
      line('edge', right, top, right, bottom),
      // Corner ticks, drawn heavier than the hairlines, point in along both sides.
      ...[
        [left, top, 1, 1],
        [right, top, -1, 1],
        [left, bottom, 1, -1],
        [right, bottom, -1, -1],
      ].flatMap(([x, y, dx, dy]) => [line('tick', x, y, x + dx * CORNER, y), line('tick', x, y, x, y + dy * CORNER)]),
      line('tick', midX, top, midX, top + MID),
      line('tick', midX, bottom, midX, bottom - MID),
      line('tick', left, midY, left + MID, midY),
      line('tick', right, midY, right - MID, midY),
    ],
  };
}
