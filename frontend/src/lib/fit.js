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
  `clamp(${min}px, ${besideCss(text, reserve)}, ${max}px)`;

// `text` in ems at `scale`, and the size at which it fills what the nearest
// container has left once `reserve` (px, or a CSS length) is kept.
const emsOf = (text, scale = 1) => (String(text).length * EM * scale).toFixed(2);
const besideCss = (text, reserve, scale = 1) =>
  `calc((100cqw - ${typeof reserve === "number" ? `${reserve}px` : reserve}) / ${emsOf(text, scale)})`;

/**
 * fitCss for an amount that shares a wrapping row, with `reserve` px (or a CSS
 * length) kept for its neighbours. Beside them it steps down as fitCss does;
 * once even `min` can't sit beside them the row wraps, and with a line to
 * itself it is `max` again unless the whole width can't hold it. CSS has no
 * "if", so the second case is picked by a term that is below zero while the
 * amount fits beside and huge as soon as it doesn't.
 */
export function fitBesideCss(text, { max, min = AMOUNT_FLOOR, reserve, scale = 1 }) {
  // `scale` is how much bigger than asked the text is drawn (useTextScale).
  const beside = besideCss(text, reserve, scale);
  const alone = `max(${beside}, calc((${min}px - ${beside}) * 1000))`;
  return `max(${min}px, min(${max}px, calc(100cqw / ${emsOf(text, scale)}), ${alone}))`;
}

/**
 * A font-size for one of two labelled amounts that share a wrapping row `gap`
 * px apart. Side by side they step down together, to the one size at which both
 * columns fit; a column is as wide as its amount or its label, whichever is
 * more. Once 12px won't do that the row wraps, and each amount is `max` again
 * unless the whole width can't hold it. `label` and `otherLabel` are the
 * labels' widths in px as drawn (textWidth).
 */
export function fitPairCss(text, { other, label, otherLabel, max, gap, min = AMOUNT_FLOOR, scale = 1 }) {
  const px = (n) => `${Math.ceil(n)}px`;
  const beside = `min(${[
    // Both amounts wider than their labels, then one label wider than its amount.
    besideCss(`${text}${other}`, gap, scale),
    besideCss(text, px(gap + otherLabel), scale),
    besideCss(other, px(gap + label), scale),
    // The labels alone don't fit side by side: far below zero.
    `calc((100cqw - ${px(gap + label + otherLabel)}) * 1000)`,
  ].join(", ")})`;
  const alone = `max(${beside}, calc((${min}px - ${beside}) * 1000))`;
  return `max(${min}px, min(${max}px, calc(100cqw / ${emsOf(text, scale)}), ${alone}))`;
}

/**
 * fitCss for an amount with its line to itself, drawn `scale` times bigger than
 * asked (useTextScale): it steps down to its line at any text size.
 */
export const fitScaledCss = (text, { max, min = AMOUNT_FLOOR, scale = 1 }) =>
  `clamp(${min}px, ${besideCss(text, 0, scale)}, ${max}px)`;

/**
 * A value picked by how long `text` is: `steps` are [longerThan, value] pairs,
 * longest first, and the first one `text` is longer than wins; `otherwise`
 * when it is shorter than all of them. For figures that step down a size at a
 * time as they grow.
 */
export function stepBy(text, steps, otherwise) {
  const length = String(text).length;
  const hit = steps.find(([longerThan]) => length > longerThan);
  return hit ? hit[1] : otherwise;
}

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
export function axisWidth(labels, scale = 1) {
  const widest = Math.max(0, ...labels.map((l) => textWidth(l, 12)));
  // 10% over: a capital M or a $ is wider than the 0.6em estimate.
  return Math.max(48, Math.ceil(widest * scale * 1.1) + 8);
}

/**
 * The labels a nice axis topping out near `top` is likely to print, for sizing
 * it: quarter steps up to a quarter over, each to two significant digits.
 */
export const tickLabels = (top) =>
  [0.25, 0.5, 0.75, 1, 1.25].map((f) => shortMoney(Number((top * f).toPrecision(2))));

/**
 * A figure's width in digits, for shrinking it to fit: a comma or point takes
 * about half of one.
 */
export const figureUnits = (text) => text.length - text.replace(/[^,.]/g, "").length / 2;

// fitText's own estimate, finer than EM: it counts a comma or point as half a
// figure. A character's width in ems, rounded up so the estimate errs towards fitting:
// one tabular figure, and one character of a button label.
const FIGURE_EM = 0.57;
export const LABEL_EM = 0.56;

/**
 * Style that shrinks `chars` characters to the width of their size container,
 * never above `max` and, when given, never below `min`. The count is also set
 * as --{name}-chars.
 */
export function fitText(name, chars, max, { min, em = FIGURE_EM } = {}) {
  const count = `--${name}-chars`;
  const fit = `calc(100cqi / (var(${count}) * ${em}))`;
  return {
    [count]: chars,
    fontSize: min ? `clamp(${min}, ${fit}, ${max})` : `min(${max}, ${fit})`,
  };
}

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
