// The height Home's streak card last drew, kept on this device so the space held
// while it loads is the right size and Recent doesn't move (ADR 0041). Per
// account, card width and text size: any of them wraps the card's lines
// differently.

import { tokenUserId } from "@/api/client";

const PREFIX = "bnm_streak_height";
// Taller than any card draws, so anything past it isn't a height we stored.
const TALLEST = 3000;

/** Where `box`'s height is kept; null signed out or before it has a width. */
function keyFor(box) {
  const account = tokenUserId();
  const width = Math.round(box.getBoundingClientRect().width);
  if (!account || !width) return null;
  const probe = document.createElement("span");
  probe.className = "text-[16px]";
  box.appendChild(probe);
  const textSize = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return `${PREFIX}:${account}:${width}:${textSize}`;
}

const usable = (height) => height > 0 && height <= TALLEST;

/** The height to hold in `box`, or null when nothing usable is remembered. */
export function readStreakHeight(box) {
  try {
    const key = keyFor(box);
    const height = key ? Number(localStorage.getItem(key)) : 0;
    return usable(height) ? height : null;
  } catch {
    // Storage refused: hold the ordinary shape.
    return null;
  }
}

export function rememberStreakHeight(box) {
  try {
    const key = keyFor(box);
    const { height } = box.getBoundingClientRect();
    if (key && usable(height)) localStorage.setItem(key, String(height));
  } catch {
    // Storage full or refused: the next visit holds the ordinary shape.
  }
}
