// Ticket 101: Home's page chunk and its imports would only be asked for once the
// main bundle had run. Their names are hashed per build, so the build writes
// them into index.html's <meta name="home-chunks">, and the inline script there
// preloads them when the page is Home. They go in a tag of their own, not in the
// script, whose text must stay the same for its CSP hash.
const SLOT = '<meta name="home-chunks" content="" />';
const PAGE = /\/src\/pages\/HomePage\.jsx$/;

// A chunk and everything it imports statically, which is what has to arrive
// before it can run. Lazy imports inside it can wait.
function withImports(bundle, fileName, seen = new Set()) {
  if (seen.has(fileName)) return seen;
  seen.add(fileName);
  for (const next of bundle[fileName]?.imports ?? []) withImports(bundle, next, seen);
  return seen;
}

export function homePreload() {
  let base = "/";
  return {
    name: "home-preload",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post", // after the bundle exists
      handler(html, { bundle }) {
        if (!bundle) return html; // the dev server serves unbundled modules
        if (!html.includes(SLOT)) throw new Error(`home-preload: index.html has no ${SLOT}`);
        const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
        const home = chunks.find((c) => PAGE.test(c.facadeModuleId?.replaceAll("\\", "/") ?? ""));
        if (!home) throw new Error("home-preload: the build has no chunk for pages/HomePage.jsx");
        // Vite already preloads what the entry imports.
        const loaded = new Set();
        for (const c of chunks) if (c.isEntry) withImports(bundle, c.fileName, loaded);
        const wanted = [...withImports(bundle, home.fileName)].filter((f) => !loaded.has(f));
        return html.replace(SLOT, SLOT.replace('""', `"${wanted.map((f) => base + f).join(" ")}"`));
      },
    },
  };
}
