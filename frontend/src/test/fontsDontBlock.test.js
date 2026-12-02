import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// P2: the Google Fonts stylesheet used to be a parser-inserted <link
// rel="stylesheet"> in <head>, which holds back first paint until it arrives
// (the last thing to land on Slow 4G). The CSP forbids inline scripts, so the
// usual onload trick is out: an external script adds the link instead, and a
// stylesheet added by script doesn't block rendering. Read from disk because
// jsdom lays nothing out and loads no stylesheets.
const root = process.cwd();
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const FONTS = "https://fonts.googleapis.com/css2";

describe("web fonts load without blocking first paint", () => {
  it("index.html has no render-blocking stylesheet from the fonts host", () => {
    // The <noscript> fallback is allowed: it only exists when scripts don't run.
    const live = html.replace(/<noscript>[^]*?<\/noscript>/g, "");
    const links = [...live.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]);
    const outsideNoscript = links.filter(
      (l) => /rel="stylesheet"/.test(l) && l.includes(FONTS)
    );
    expect(outsideNoscript).toEqual([]);
  });

  it("an external script adds the stylesheet, and index.html loads it without blocking", () => {
    expect(html).toMatch(/<script\b[^>]*src="\/fonts-init\.js"[^>]*\basync\b/);
    const script = fs.readFileSync(path.join(root, "public/fonts-init.js"), "utf8");
    expect(script).toContain(FONTS);
    expect(script).toContain("family=Geist");
    expect(script).toMatch(/appendChild|append\(/);
  });

  it("keeps a <noscript> stylesheet so the fonts still load without scripts", () => {
    expect(html).toMatch(/<noscript>[^]*rel="stylesheet"[^]*fonts\.googleapis\.com[^]*<\/noscript>/);
  });
});
