import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Reduce Motion drops movement, not meaning. The tint over a row that just
// landed is opacity only and says where the row is, so it keeps its full fade
// instead of the global rule's 0.01ms (which, with the 0.3s delay left in,
// made it a 0.3s flash). Read from disk because jsdom applies no stylesheets.
const css = fs.readFileSync(path.join(process.cwd(), "src/index.css"), "utf8");

describe("the landed-row tint under Reduce Motion", () => {
  it("keeps its 2.2s fade inside a prefers-reduced-motion block", () => {
    const blocks = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([^]*?)\n {2}\}/g)].map(
      (m) => m[1]
    );
    const exempt = blocks.find((b) => b.includes(".animate-row-land"));
    expect(exempt).toBeDefined();
    expect(exempt).toMatch(/\.animate-row-land\s*\{\s*animation-duration:\s*2\.2s !important;/);
  });
});
