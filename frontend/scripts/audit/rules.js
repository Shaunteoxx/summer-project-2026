// The two global rules of the UI review ("The two global rules"), as pure
// logic: type floor, tap floor and contrast. The audit script loads this file
// into the real page; rules.test.js covers it in jsdom.

/** Chrome's computed colour forms → {r,g,b (0–255), a}. Null if unreadable. */
export function parseColor(value) {
  const text = String(value).trim();
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const match = text.match(/^(rgba?|color)\((.*)\)$/);
  if (!match) return null;
  const srgb = match[1] === "color";
  if (srgb && !match[2].startsWith("srgb ")) return null;
  const parts = match[2].replace(/^srgb /, "").split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) return null;
  const [r, g, b, a = 1] = parts;
  const scale = srgb ? 255 : 1;
  return { r: r * scale, g: g * scale, b: b * scale, a };
}

/** `top` painted over `bottom`. */
export function composite(top, bottom) {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (k) => (top[k] * top.a + bottom[k] * bottom.a * (1 - top.a)) / a;
  return { r: mix("r"), g: mix("g"), b: mix("b"), a };
}

function luminance({ r, g, b }) {
  const linear = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio of two opaque colours. */
export function contrastRatio(one, two) {
  const [hi, lo] = [luminance(one), luminance(two)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const INTERACTIVE = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "select",
  "textarea",
  "summary",
  "[role=button]",
  "[role=link]",
  "[role=switch]",
  "[role=tab]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=menuitem]",
  "[role=option]",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/** Something a person taps. Disabled controls count: they will be enabled. */
export function isInteractive(el) {
  return el.matches(INTERACTIVE);
}

export const TAP_FLOOR = 44;
// Layout lands on fractions of a pixel.
const SLACK = 0.5;

const bigEnough = ({ width, height }) =>
  width >= TAP_FLOOR - SLACK && height >= TAP_FLOOR - SLACK;

/**
 * Whether a tap area of 44×44 reaches this control: its own box, the box of a
 * label that forwards the tap, or an area grown past the box (a negative-inset
 * pseudo-element), found by asking how far from the centre taps still land.
 * A wrapper that doesn't receive the tap earns nothing.
 */
export function hitArea(el, { rectOf, elementAt }) {
  const own = rectOf(el);
  const result = (ok) => ({ ok, width: own.width, height: own.height });
  const labels = [...(el.labels ?? [])];
  if ([el, ...labels].some((node) => bigEnough(rectOf(node)))) return result(true);

  const x = own.left + own.width / 2;
  const y = own.top + own.height / 2;
  const lands = (dx, dy) => {
    const hit = elementAt(x + dx, y + dy);
    return Boolean(hit) && [el, ...labels].some((node) => node.contains(hit));
  };
  // How far from the centre taps keep landing, a pixel at a time.
  const run = (dx, dy) => {
    let far = 0;
    while (far < TAP_FLOOR && lands(dx * (far + 1), dy * (far + 1))) far += 1;
    return far;
  };
  return result(
    lands(0, 0) && bigEnough({ width: run(-1, 0) + run(1, 0) + 1, height: run(0, -1) + run(0, 1) + 1 })
  );
}

export const TYPE_FLOOR = 12;
export const CONTRAST_FLOOR = 4.5;

// ADR 0012: the tab bar's labels stay at 10px, the one exception. By where the
// text is, so a stray 10px anywhere else still fails.
const TYPE_EXEMPT = 'nav[aria-label="Primary"]';

export function underTypeFloor(el, fontSize) {
  return fontSize < TYPE_FLOOR - 0.01 && !el.closest(TYPE_EXEMPT);
}

/**
 * Contrast of text against `layers`, the backgrounds behind it with the nearest
 * first. `opacity` is the text's combined CSS opacity.
 */
export function textContrast({ color, opacity = 1, layers }) {
  const backdrop = backdropOf(layers);
  return contrastRatio(composite({ ...color, a: color.a * opacity }, backdrop), backdrop);
}

/** The one colour `layers` (nearest first) add up to, on a white page. */
export function backdropOf(layers) {
  let backdrop = { r: 0, g: 0, b: 0, a: 0 };
  for (const layer of layers) {
    backdrop = composite(backdrop, layer);
    if (backdrop.a >= 1) break;
  }
  return composite(backdrop, { r: 255, g: 255, b: 255, a: 1 });
}
