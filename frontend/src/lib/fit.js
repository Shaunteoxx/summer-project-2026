/**
 * Fitting an amount into the room it has (ADR 0035): amounts are never cut.
 * They step down to 12px, and past that they move to their own line (or, in a
 * ring, out of it).
 *
 * Tabular digits are about 0.6em wide and the commas and point a little less,
 * so this over-estimates slightly, which is the safe side for "never cut".
 */
const EM = 0.6;
export const AMOUNT_FLOOR = 12;

/**
 * The font size for `text` in `width` px: `max` when it fits at that size, the
 * largest size down to `min` that does, or null when even `min` is too wide.
 */
export function fitSize(text, width, max, min = AMOUNT_FLOOR) {
  const px = Math.floor(width / (String(text).length * EM));
  if (px >= max) return max;
  return px >= min ? px : null;
}

/**
 * A font-size for an amount in a flexible box: the largest size, up to `max`,
 * at which `text` fits what is left of the nearest container's width once
 * `reserve` px are taken for whatever shares its line (a number, or a CSS
 * length expression such as "(86px + var(--floor))" when part of it is a
 * variable). Floors at `min`; the caller lets the row wrap when even that
 * doesn't fit. Needs `container-type: inline-size` (see CONTAINER) on an
 * ancestor.
 */
export const fitCss = (text, { max, min = AMOUNT_FLOOR, reserve = 0 }) =>
  `clamp(${min}px, calc((100cqw - ${typeof reserve === "number" ? `${reserve}px` : reserve}) / ${(String(text).length * EM).toFixed(2)}), ${max}px)`;

/**
 * How wide `text` is on one line at `px`, estimated the way fitSize does (a
 * little over, the safe side). For deciding whether two things share a line
 * at whatever size the text is actually drawn.
 */
export const textWidth = (text, px) => String(text).length * px * EM;

/**
 * The width of a chart's value axis (px) for its tick `labels`, so they stay
 * whole: 48 at the normal size, wider when the text is drawn `scale` times
 * bigger or a label runs long. 8px is the air between a label and the plot.
 */
export function axisWidth(labels, scale = 1, { fontPx = 12, min = 48, air = 8 } = {}) {
  const widest = Math.max(0, ...labels.map((l) => textWidth(l, fontPx)));
  // 10% over: a capital M or a $ is wider than the 0.6em estimate.
  return Math.max(min, Math.ceil(widest * scale * 1.1) + air);
}

/**
 * The labels a nice axis topping out near `top` is likely to print, for sizing
 * it: quarter steps up to a quarter over, each to two significant digits.
 */
export const tickLabels = (top) =>
  [0.25, 0.5, 0.75, 1, 1.25].map((f) => shortMoney(Number((top * f).toPrecision(2))));

/** Style that makes an element the container fitCss measures against. */
export const CONTAINER = { containerType: "inline-size" };

/**
 * A chart axis label in its short form (ADR 0035): "$950", "$1.5K", "$100M".
 * Whole numbers stay whole, so ordinary axes read as they always did.
 */
export function shortMoney(n) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const units = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (let i = 0; i < units.length; i++) {
    const [size, letter] = units[i];
    if (abs < size) continue;
    const v = Math.round((abs / size) * 10) / 10;
    // 999,960 rounds up to 1000K; say 1M instead.
    if (v >= 1000 && i > 0) return `${sign}$1${units[i - 1][1]}`;
    return `${sign}$${Number.isInteger(v) ? v : v.toFixed(1)}${letter}`;
  }
  // Under a thousand the fractions stay, trimmed ("$0.25", "$2.5", "$12"), so
  // a chart that tops out at a dollar doesn't tick $0, $0, $1, $1, $1.
  const cents = Math.round(abs * 100) / 100;
  if (cents === 0) return "$0";
  return `${sign}$${Number(cents.toFixed(2))}`;
}
