// jsdom applies no stylesheet, so an `hsl(var(--x))` colour on an element says
// nothing about what reaches the screen. This resolves it against the tokens in
// index.css, for a given theme.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(here, "../index.css"), "utf8");

// The first `:root {` and `.dark {` blocks are the palettes.
const block = (selector) => {
  const body = css.split(new RegExp(`\\n\\s*${selector} \\{`))[1]?.split("}")[0] ?? "";
  return Object.fromEntries(
    [...body.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/--([\w-]+):\s*([^;]+);/g)].map(
      (m) => [m[1], m[2].trim()]
    )
  );
};
const light = block(":root");
const dark = { ...light, ...block("\\.dark") };

const hslToRgb = (h, s, l) => {
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  });
};
const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** [r, g, b] of a colour string as the given theme would paint it. */
export function resolveColor(value, theme) {
  const tokens = theme === "dark" ? dark : light;
  const expand = (v) =>
    v.replace(/var\(--([\w-]+)\)/g, (_, name) => {
      if (!(name in tokens)) throw new Error(`--${name} is not defined (${theme})`);
      return expand(tokens[name]);
    });
  const flat = expand(value.trim());
  if (flat.startsWith("#")) return hexToRgb(flat);
  if (flat.startsWith("rgb")) return flat.match(/[\d.]+/g).slice(0, 3).map(Number);
  const [h, s, l] = flat.match(/[\d.]+/g).map(Number);
  return hslToRgb(h, s / 100, l / 100);
}

/** Within one 8-bit level: tokens are HSL to one decimal place. */
export function expectColor(expect, value, theme, hex) {
  const got = resolveColor(value, theme);
  hexToRgb(hex).forEach((channel, i) =>
    expect(Math.abs(got[i] - channel), `${value} in ${theme} should be ${hex}, got rgb(${got.map(Math.round)})`).toBeLessThanOrEqual(1)
  );
}
