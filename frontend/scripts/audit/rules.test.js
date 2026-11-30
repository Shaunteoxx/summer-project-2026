import { describe, expect, it } from "vitest";

import {
  composite,
  contrastRatio,
  hitArea,
  isInteractive,
  parseColor,
  textContrast,
  underTypeFloor,
} from "./rules.js";

describe("contrast maths", () => {
  it("gives WCAG's 21:1 for black on white and 1:1 for a colour on itself", () => {
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, black)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, white)).toBe(1);
  });

  it("puts #767676 on white just over 4.5:1 and #777777 just under", () => {
    const white = parseColor("rgb(255, 255, 255)");
    expect(contrastRatio(parseColor("rgb(118, 118, 118)"), white)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseColor("rgb(119, 119, 119)"), white)).toBeLessThan(4.5);
  });

  it("reads the colour forms Chrome computes", () => {
    expect(parseColor("rgb(1, 2, 3)")).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    expect(parseColor("rgba(1, 2, 3, 0.5)")).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseColor("rgb(1 2 3 / 0.25)")).toEqual({ r: 1, g: 2, b: 3, a: 0.25 });
    expect(parseColor("color(srgb 1 0 0.5 / 0.5)")).toEqual({ r: 255, g: 0, b: 127.5, a: 0.5 });
    expect(parseColor("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColor("none")).toBeNull();
  });

  it("blends a translucent colour over what is behind it", () => {
    const half = { r: 0, g: 0, b: 0, a: 0.5 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    expect(composite(half, white)).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
  });
});

const dom = (html) => {
  document.body.innerHTML = html;
  return (selector) => document.querySelector(selector);
};
const box = (width, height, left = 0, top = 0) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

describe("which elements count as interactive", () => {
  it.each([
    "<button>x</button>",
    "<button disabled>x</button>",
    '<a href="/more">x</a>',
    "<input>",
    '<input type="date">',
    "<select></select>",
    "<textarea></textarea>",
    "<summary>x</summary>",
    '<div role="button">x</div>',
    '<div role="switch">x</div>',
    '<div role="tab">x</div>',
    '<div role="option">x</div>',
    '<div tabindex="0">x</div>',
  ])("counts %s", (html) => {
    dom(html);
    expect(isInteractive(document.body.firstElementChild)).toBe(true);
  });

  it.each([
    "<div>x</div>",
    "<a>no href</a>",
    '<input type="hidden">',
    '<div role="dialog" tabindex="-1">x</div>',
    '<svg><path/></svg>',
    "<label>x</label>",
  ])("leaves out %s", (html) => {
    dom(html);
    expect(isInteractive(document.body.firstElementChild)).toBe(false);
  });
});

describe("hit area", () => {
  // The page's geometry, which jsdom doesn't have: each element's box by id,
  // and what a tap at a point lands on.
  const page = (boxes, at = () => null) => ({
    rectOf: (el) => boxes[el.id] ?? box(0, 0),
    elementAt: at,
  });

  it("passes a 16px icon inside a 44×44 button, as one control", () => {
    const $ = dom('<button id="b"><svg id="icon"></svg></button>');
    expect(isInteractive($("#icon"))).toBe(false);
    expect(hitArea($("#b"), page({ b: box(44, 44), icon: box(16, 16) })).ok).toBe(true);
  });

  it("fails a 36×36 button and says its size", () => {
    const $ = dom('<button id="b">x</button>');
    expect(hitArea($("#b"), page({ b: box(36, 36) }))).toEqual({ ok: false, width: 36, height: 36 });
  });

  it("allows for sub-pixel layout, not a short side", () => {
    const $ = dom('<button id="b">x</button>');
    expect(hitArea($("#b"), page({ b: box(43.99, 43.99) })).ok).toBe(true);
    expect(hitArea($("#b"), page({ b: box(200, 43) })).ok).toBe(false);
  });

  it("takes the box of a label that wraps the control or points at it", () => {
    const $ = dom('<label id="w"><input id="a" type="checkbox"></label><input id="c"><label id="f" for="c">x</label>');
    const geometry = page({ a: box(16, 16), w: box(300, 48), c: box(300, 20), f: box(300, 44) });
    expect(hitArea($("#a"), geometry).ok).toBe(true);
    expect(hitArea($("#c"), geometry).ok).toBe(true);
  });

  it("does not credit a bigger wrapper that wouldn't receive the tap", () => {
    const $ = dom('<div id="w"><button id="b">x</button></div>');
    const geometry = page({ w: box(100, 60), b: box(30, 20, 35, 20) }, (x, y) =>
      x >= 35 && x <= 65 && y >= 20 && y <= 40 ? $("#b") : $("#w")
    );
    expect(hitArea($("#b"), geometry).ok).toBe(false);
  });

  it("counts a grown area that sits off-centre, and only as far as taps land", () => {
    const $ = dom('<button id="b">x</button>');
    // Box 30×20 centred on (50, 30); taps land from `top` down to `bottom`.
    const reaching = (top, bottom) =>
      page({ b: box(30, 20, 35, 20) }, (x, y) =>
        x >= 20 && x <= 80 && y >= top && y <= bottom ? $("#b") : null
      );
    expect(hitArea($("#b"), reaching(0, 48)).ok).toBe(true);
    expect(hitArea($("#b"), reaching(6, 46)).ok).toBe(false);
  });

  it("passes a small control whose tap area is grown past its box", () => {
    // e.g. a ::before with a negative inset: taps 22px out still reach it.
    const $ = dom('<button id="b">x</button>');
    const geometry = page({ b: box(30, 20, 35, 20) }, (x, y) =>
      Math.abs(x - 50) <= 22 && Math.abs(y - 30) <= 22 ? $("#b") : null
    );
    expect(hitArea($("#b"), geometry).ok).toBe(true);
  });
});

describe("type floor", () => {
  it("fails anything under 12px and passes 12px and up", () => {
    const $ = dom('<p id="p">x</p>');
    expect(underTypeFloor($("#p"), 11)).toBe(true);
    expect(underTypeFloor($("#p"), 11.5)).toBe(true);
    expect(underTypeFloor($("#p"), 12)).toBe(false);
    expect(underTypeFloor($("#p"), 12.5)).toBe(false);
  });

  it("exempts the tab bar's labels by where they are, not by their size", () => {
    const $ = dom(
      '<nav aria-label="Primary"><a href="/"><span id="tab">Home</span></a></nav>' +
        '<nav aria-label="Other"><span id="other">x</span></nav><span id="stray">x</span>'
    );
    expect(underTypeFloor($("#tab"), 10)).toBe(false);
    expect(underTypeFloor($("#other"), 10)).toBe(true);
    expect(underTypeFloor($("#stray"), 10)).toBe(true);
  });
});

describe("text against what is behind it", () => {
  const white = parseColor("rgb(255, 255, 255)");
  const black = parseColor("rgb(0, 0, 0)");
  const clear = parseColor("transparent");

  it("stops at the first opaque layer, looking back from the text", () => {
    expect(textContrast({ color: black, layers: [clear, white, black] })).toBeCloseTo(21, 5);
  });

  it("blends translucent layers on the way down", () => {
    // White text on 50% black over white: the backdrop is #808080, 3.95:1.
    const veil = { ...black, a: 0.5 };
    expect(textContrast({ color: white, layers: [veil, white] })).toBeCloseTo(3.98, 1);
  });

  it("counts faded text as the colour it ends up", () => {
    const faded = textContrast({ color: black, opacity: 0.5, layers: [white] });
    expect(faded).toBeCloseTo(3.98, 1);
  });

  it("assumes a white page when nothing paints a background", () => {
    expect(textContrast({ color: black, layers: [] })).toBeCloseTo(21, 5);
  });
});
