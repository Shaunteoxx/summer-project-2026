// Ticket 101: Home's lazy chunks start downloading as the page loads. The build
// writes their (hashed) names into index.html; the script there asks for them
// when the page is Home. The script side is in lib/earlyInline.test.js.
import { describe, it, expect } from "vitest";

import { homePreload } from "../../homePreload.js";

const chunk = (fileName, imports = [], extra = {}) => ({
  type: "chunk",
  fileName,
  imports,
  dynamicImports: [],
  isEntry: false,
  facadeModuleId: null,
  ...extra,
});

const HOME = "/repo/frontend/src/pages/HomePage.jsx";
const bundleOf = (...chunks) => Object.fromEntries(chunks.map((c) => [c.fileName, c]));
const bundle = bundleOf(
  chunk("assets/index-a.js", ["assets/vendor-a.js"], { isEntry: true }),
  chunk("assets/vendor-a.js"),
  chunk("assets/HomePage-a.js", ["assets/card-a.js", "assets/vendor-a.js"], {
    facadeModuleId: HOME,
    dynamicImports: ["assets/chart-a.js"],
  }),
  chunk("assets/card-a.js", ["assets/deep-a.js", "assets/index-a.js"]),
  chunk("assets/deep-a.js", ["assets/card-a.js"]),
  chunk("assets/chart-a.js"),
  chunk("assets/StatsPage-a.js", ["assets/stats-only-a.js"], {
    facadeModuleId: "/repo/frontend/src/pages/StatsPage.jsx",
  }),
  chunk("assets/stats-only-a.js"),
  { type: "asset", fileName: "assets/index-a.css" }
);

const HTML = '<meta name="home-chunks" content="" /><script>x()</script>';

const run = (html, ctx) => {
  const plugin = homePreload();
  plugin.configResolved({ base: "/" });
  return plugin.transformIndexHtml.handler(html, ctx);
};

describe("the build names Home's chunks in index.html", () => {
  it("lists the Home chunk and what it imports, without what the entry already loads", () => {
    expect(run(HTML, { bundle })).toBe(
      '<meta name="home-chunks" content="/assets/HomePage-a.js /assets/card-a.js /assets/deep-a.js" /><script>x()</script>'
    );
  });

  it("leaves the list empty under the dev server, which has no bundle", () => {
    expect(run(HTML, {})).toBe(HTML);
  });

  it("fails the build if there is no Home chunk, rather than preloading nothing", () => {
    expect(() => run(HTML, { bundle: bundleOf(chunk("assets/index-a.js")) })).toThrow(/HomePage/);
  });

  it("fails the build if index.html has nowhere to put the list", () => {
    expect(() => run("<p></p>", { bundle })).toThrow(/home-chunks/);
  });
});
