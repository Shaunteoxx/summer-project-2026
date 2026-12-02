import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// jsdom does no layout, so the scroller's rules are checked where they live:
// a focused control scrolls clear of the sticky header and the floating dock
// only if the root scroller carries scroll-padding for both (ticket 54, K1).
const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
const htmlRule = css.match(/\n\s*html\s*\{([^}]*)\}/)?.[1] ?? "";

describe("root scroller keeps focus clear of the bars", () => {
  it("pads the bottom by the dock's clearance", () => {
    expect(htmlRule).toMatch(/scroll-padding-bottom:\s*var\(--dock-clear\)/);
  });
  it("pads the top by the header, safe area included", () => {
    expect(htmlRule).toMatch(/scroll-padding-top:[^;]*safe-area-inset-top/);
  });
});
