// Runs inside the audited page (served by Vite, imported by the audit script).
// Walks what is on screen and measures it against rules.js. With a sheet open,
// only the sheet is measured: the page behind it was measured on its own.
import {
  CONTRAST_FLOOR,
  TAP_FLOOR,
  TYPE_FLOOR,
  backdropOf,
  hitArea,
  isInteractive,
  parseColor,
  textContrast,
  underTypeFloor,
} from "./rules.js";

const round = (n) => Math.round(n * 10) / 10;
const clip = (text) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 48 ? `${flat.slice(0, 47)}…` : flat;
};

/** What the element is, and (apart, so repeats can be merged) what it says. */
function describe(el, text) {
  const name =
    text ??
    (el.getAttribute("aria-label") ||
      el.textContent ||
      el.getAttribute("placeholder") ||
      el.getAttribute("alt") ||
      el.getAttribute("type") ||
      "");
  const tour = el.closest("[data-tour]")?.getAttribute("data-tour");
  return { kind: `${el.tagName.toLowerCase()}${tour ? ` in ${tour}` : ""}`, name: clip(name) };
}

/** The element's opacity with its ancestors' multiplied in. */
function opacityOf(el) {
  let opacity = 1;
  for (let node = el; node; node = node.parentElement) {
    opacity *= Number(getComputedStyle(node).opacity);
  }
  return opacity;
}

function rendered(el) {
  if (el.closest("[inert]")) return false;
  const style = getComputedStyle(el);
  if (style.display === "none" || style.visibility !== "visible") return false;
  const { width, height } = el.getBoundingClientRect();
  // 1px or less is the screen-reader-only recipe.
  return width > 1 && height > 1;
}

/** The text an element shows itself, as opposed to through its children. */
function ownText(el) {
  if (el.matches("input, textarea")) {
    if (["hidden", "checkbox", "radio", "range", "color", "file"].includes(el.type)) return null;
    if (el.value) return { text: el.value };
    if (el.placeholder) return { text: el.placeholder, pseudo: "::placeholder" };
    return el.type === "date" ? { text: "(date field)" } : null;
  }
  if (el.matches("select")) {
    return { text: el.selectedOptions[0]?.textContent ?? "" };
  }
  const text = [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent)
    .join("")
    .trim();
  return text ? { text } : null;
}

/** The backgrounds painted behind `el`'s text, nearest first. */
function layersBehind(el) {
  el.scrollIntoView({ block: "center", inline: "center" });
  const range = document.createRange();
  const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
  if (node) range.selectNodeContents(node);
  const rect = (node && range.getClientRects()[0]) || el.getBoundingClientRect();
  // The whole paint stack, not only ancestors: a sliding pill behind a segment
  // label is its sibling. Anything above the text (the dock) comes before it.
  const stack = document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  let from = stack.indexOf(el);
  let behind = from >= 0 ? stack.slice(from) : [];
  if (from < 0) {
    for (let up = el; up; up = up.parentElement) behind.push(up);
  }
  return behind.map((layer) => {
    const style = getComputedStyle(layer);
    // An SVG shape paints its fill, not a background (a badge's numeral sits on a disc).
    const shape = layer instanceof SVGGeometryElement;
    const color = parseColor(shape ? style.fill : style.backgroundColor);
    if (!color) return { r: 0, g: 0, b: 0, a: 0 };
    const own = shape ? Number(style.fillOpacity) : 1;
    return { ...color, a: color.a * own * opacityOf(layer) };
  });
}

const rgb = ({ r, g, b }) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;

export function collect() {
  const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')];
  const root = dialogs.at(-1) ?? document.body;
  const elements = [root, ...root.querySelectorAll("*")];
  const found = [];
  const report = (rule, element, measure) => found.push({ rule, ...element, measure });

  // Tap floor, with the page's own pointer-events: a real tap respects them.
  for (const el of elements) {
    if (!isInteractive(el) || !rendered(el) || getComputedStyle(el).pointerEvents === "none") {
      continue;
    }
    el.scrollIntoView({ block: "center", inline: "center" });
    const { ok, width, height } = hitArea(el, {
      rectOf: (node) => node.getBoundingClientRect(),
      elementAt: (x, y) => document.elementFromPoint(x, y),
    });
    if (!ok) {
      report("tap", describe(el), `${round(width)}×${round(height)} (floor ${TAP_FLOOR}×${TAP_FLOOR})`);
    }
  }

  // Everything can be hit while the paint stack is read.
  const everything = document.createElement("style");
  everything.textContent = "*, *::before, *::after { pointer-events: auto !important; }";
  document.head.append(everything);

  for (const el of elements) {
    if (el.matches("style, script, title, option, noscript")) continue;
    const own = ownText(el);
    if (!own || !rendered(el)) continue;
    const opacity = opacityOf(el);
    if (opacity < 0.05) continue;
    const style = getComputedStyle(el, own.pseudo);
    const size = parseFloat(style.fontSize);
    const element = describe(el, own.text);

    if (underTypeFloor(el, size)) {
      report("type", element, `${round(size)}px (floor ${TYPE_FLOOR}px)`);
    }

    // WCAG 1.4.3 leaves out inactive controls and pure decoration (emoji draw
    // in their own colours).
    if (el.closest(':disabled, [aria-disabled="true"]')) continue;
    if (!own.text.replace(/\p{Extended_Pictographic}|\u200D|\uFE0F|\s/gu, "")) continue;
    const paint = el instanceof SVGElement ? style.fill : style.color;
    const color = parseColor(paint);
    if (!color) {
      report("contrast", element, `unreadable colour ${paint}`);
      continue;
    }
    if (color.a === 0) continue;
    const layers = layersBehind(el);
    const ratio = textContrast({ color, opacity, layers });
    if (ratio < CONTRAST_FLOOR) {
      report(
        "contrast",
        element,
        `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1 (floor ${CONTRAST_FLOOR}:1), ` +
          `text ${rgb(color)} over ${rgb(backdropOf(layers))}`
      );
    }
  }

  everything.remove();
  window.scrollTo(0, 0);
  return found;
}
