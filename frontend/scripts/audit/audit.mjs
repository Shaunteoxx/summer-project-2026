/**
 * Floor audit: drives the real app over every page and sheet and prints each
 * break of the two global rules (design/UI_REVIEW.md): text under 12px, a hit
 * area under 44×44, text under 4.5:1.
 *
 *   npm run audit                          # everything, about 5 minutes
 *   npm run audit -- --only home,more      # screens whose id contains these
 *   npm run audit -- --list                # screen ids
 *
 * Needs `npm ci` in frontend/ and backend/, and Chrome (CHROME_PATH). Nothing
 * else: it starts its own in-memory MongoDB, API, Vite and headless Chrome,
 * with throwaway secrets and no .env.
 *
 * Flags (env in brackets):
 *   --api-port N     [AUDIT_API_PORT, 5100]     give parallel runs their own
 *   --web-port N     [AUDIT_WEB_PORT, 5200]     three ports
 *   --chrome-port N  [AUDIT_CHROME_PORT, 9300]
 *   --only a,b       --mode month,days,term     --width 320,375
 *   --theme light,dark
 *   --out FILE       write the report there too
 *   --shots DIR      screenshot every screen measured
 *   --jobs N         tabs at once (4)
 *
 * Exit code: 0 clean, 1 violations, 2 a screen couldn't be opened (or the
 * audit couldn't run), so a miss never reads as a pass.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { makeFixtures } from "./fixtures.js";
import { formatReport } from "./report.js";
import { SCREENS } from "./screens.js";

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BACKEND = path.resolve(FRONTEND, "../backend");

const { values: args } = parseArgs({
  options: {
    "api-port": { type: "string", default: process.env.AUDIT_API_PORT || "5100" },
    "web-port": { type: "string", default: process.env.AUDIT_WEB_PORT || "5200" },
    "chrome-port": { type: "string", default: process.env.AUDIT_CHROME_PORT || "9300" },
    only: { type: "string" },
    mode: { type: "string", default: "month,days,term" },
    width: { type: "string", default: "320,375" },
    theme: { type: "string", default: "light,dark" },
    out: { type: "string" },
    shots: { type: "string" },
    jobs: { type: "string", default: "4" },
    list: { type: "boolean" },
  },
});
const list = (value) => value.split(",").map((v) => v.trim()).filter(Boolean);
const modes = list(args.mode);
const widths = list(args.width).map(Number);
const themes = list(args.theme);
const wanted = args.only ? list(args.only) : null;
const screens = SCREENS.filter((s) => !wanted || wanted.some((w) => s.id.includes(w)));

if (args.list) {
  console.log(SCREENS.map((s) => s.id).join("\n"));
  process.exit(0);
}

const [apiPort, webPort, chromePort] = ["api-port", "web-port", "chrome-port"].map((k) => Number(args[k]));
const CHROME =
  process.env.CHROME_PATH ||
  {
    darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    linux: "/usr/bin/google-chrome",
  }[process.platform];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cleanups = [];

// A port already taken would mean measuring someone else's server or browser.
function assertFree(port) {
  return new Promise((resolve, reject) => {
    const probe = net.connect(port, "localhost");
    probe.once("connect", () => {
      probe.destroy();
      reject(new Error(`Port ${port} is in use; pass different --api-port/--web-port/--chrome-port`));
    });
    probe.once("error", () => resolve());
  });
}

async function startApi() {
  const require = createRequire(path.join(BACKEND, "package.json"));
  const { MongoMemoryServer } = require("mongodb-memory-server");
  const mongo = await MongoMemoryServer.create();
  cleanups.push(() => mongo.stop());
  const vapid = require("web-push").generateVAPIDKeys();
  const web = `http://localhost:${webPort}`;
  const api = `http://localhost:${apiPort}`;
  // Everything is set before the app loads, and dotenv never overrides what is
  // set, so a local .env can't point this at a real database.
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: path.join(os.tmpdir(), "no-such-audit.env"),
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("floor-audit"),
    JWT_SECRET: "audit-jwt-secret-at-least-32-characters-long",
    CRON_SECRET: "audit-cron-secret-at-least-32-characters-long",
    CLIENT_URL: web,
    SERVER_URL: api,
    GOOGLE_CLIENT_ID: "audit-client-id",
    GOOGLE_CLIENT_SECRET: "audit-client-secret",
    GOOGLE_CALLBACK_URL: `${api}/api/auth/google/callback`,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:audit@example.com",
  });
  const backend = (file) => import(pathToFileURL(path.join(BACKEND, file)).href);
  const { app } = await backend("index.js");
  const { connectDB } = await backend("config/db.js");
  await connectDB();
  const server = app.listen(apiPort);
  await new Promise((resolve, reject) => server.once("listening", resolve).once("error", reject));
  cleanups.push(() => server.close());
  return makeFixtures(backend);
}

async function startWeb() {
  // The proxy target is read when the config loads. VITE_API_URL is blanked so
  // a local .env can't send the app anywhere else.
  process.env.API_URL = `http://localhost:${apiPort}`;
  process.env.VITE_API_URL = "";
  const { createServer } = await import("vite");
  const vite = await createServer({
    root: FRONTEND,
    configFile: path.join(FRONTEND, "vite.config.js"),
    logLevel: "error",
    server: { port: webPort, strictPort: true, host: "localhost", hmr: false },
    // Pre-bundle up front: finding a dependency mid-run reloads the page.
    optimizeDeps: { entries: ["index.html", "src/**/*.{js,jsx}", "!src/**/*.test.*", "!src/test/**", "!src/blackbox/**"] },
  });
  await vite.listen();
  cleanups.push(() => vite.close());
}

async function startChrome() {
  const profile = await mkdtemp(path.join(os.tmpdir(), "floor-audit-"));
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${chromePort}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--hide-scrollbars",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  // SIGTERM can leave headless Chrome running.
  cleanups.push(async () => {
    chrome.kill("SIGKILL");
    await sleep(300);
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${chromePort}/json/version`);
      return connect((await res.json()).webSocketDebuggerUrl);
    } catch {
      await sleep(100);
    }
  }
  throw new Error(`Chrome didn't start (${CHROME})`);
}

/** A small DevTools Protocol client over Node's own WebSocket. */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else {
      listeners.get(message.sessionId)?.(message);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      id += 1;
      const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 30_000);
      pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return { send, listeners };
}

let visitor = 0;

async function openScreen(browser, screen, { mode, theme, width, tokens }) {
  const { browserContextId } = await browser.send("Target.createBrowserContext");
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);

  const inFlight = new Set();
  let quietSince = Date.now();
  browser.listeners.set(sessionId, ({ method, params }) => {
    if (method === "Network.requestWillBeSent") inFlight.add(params.requestId);
    else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      inFlight.delete(params.requestId);
    } else return;
    quietSince = Date.now();
  });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  // Waits until two looks a quarter-second apart find every box and word where
  // it was: a sheet still springing, a chart still drawing or a figure still
  // counting up would be measured at a size it only passes through.
  const still = async () => {
    const look = `[...document.querySelectorAll("body *")].map((el) => {
      const r = el.getBoundingClientRect();
      return r.x + "," + r.y + "," + r.width + "," + r.height + "," + getComputedStyle(el).opacity;
    }).join(";") + document.body.textContent`;
    let before = await evaluate(look);
    for (let i = 0; i < 40; i += 1) {
      await sleep(250);
      const now = await evaluate(look);
      if (now === before) return;
      before = now;
    }
    throw new Error("page never stopped moving");
  };

  const settle = async () => {
    const deadline = Date.now() + 20_000;
    await sleep(150);
    while (Date.now() < deadline) {
      const quiet = inFlight.size === 0 && Date.now() - quietSince > 400;
      if (
        quiet &&
        (await evaluate(
          `document.readyState === "complete" && !!document.querySelector("#root > *") &&
           !document.querySelector('[role="status"][aria-label^="Loading"], .animate-pulse') &&
           document.fonts.status === "loaded"`
        ))
      ) {
        await still();
        return;
      }
      await sleep(100);
    }
    throw new Error("page never finished loading");
  };

  const resize = async (w) => {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 812, deviceScaleFactor: 2, mobile: true });
  };

  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setBypassServiceWorker", { bypass: true });
  // Each load comes from its own address, so the API's rate limiter never trips.
  visitor += 1;
  await send("Network.setExtraHTTPHeaders", {
    headers: { "X-Forwarded-For": `10.${(visitor >> 8) & 255}.${visitor & 255}.1` },
  });
  if (screen.userAgent) {
    await send("Emulation.setUserAgentOverride", { userAgent: screen.userAgent, platform: "iPhone" });
  }
  await resize(width);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Emulation.setEmulatedMedia", {
    features: [
      { name: "prefers-color-scheme", value: theme },
      { name: "prefers-reduced-motion", value: "reduce" },
      { name: "prefers-reduced-transparency", value: "no-preference" },
    ],
  });
  if (screen.installed) {
    await browser.send("Browser.grantPermissions", {
      origin: `http://localhost:${webPort}`,
      permissions: ["notifications"],
      browserContextId,
    });
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `Object.defineProperty(navigator, "standalone", { get: () => true });`,
    });
  }
  const token = screen.user ? tokens[`${screen.user}:${mode}`] : null;
  if (screen.user && !token) throw new Error(`no fixture user ${screen.user}:${mode}`);
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `localStorage.setItem("bnm_theme", ${JSON.stringify(theme)});
      ${token ? `localStorage.setItem("bnm_token", ${JSON.stringify(token)});` : ""}`,
  });
  await send("Page.navigate", { url: `http://localhost:${webPort}${screen.path}` });
  await settle();

  for (const step of screen.steps ?? []) {
    const selector = typeof step.css === "object" ? step.css[mode] : step.css;
    const target = step.into
      ? `document.querySelector(${JSON.stringify(step.into)})`
      : selector
        ? `document.querySelector(${JSON.stringify(selector)})`
        : `[...([...document.querySelectorAll('[aria-modal="true"]')].at(-1) ?? document).querySelectorAll("button")]
             .find((b) => b.textContent.trim().startsWith(${JSON.stringify(step.text)}))`;
    const act = step.into
      ? `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(step.type)});
         el.dispatchEvent(new Event("input", { bubbles: true }));`
      : "el.click();";
    let done = false;
    for (let i = 0; i < 50 && !done; i += 1) {
      done = await evaluate(`(() => { const el = ${target}; if (!el) return false; ${act} return true; })()`);
      if (!done) await sleep(100);
    }
    if (!done) throw new Error(`nothing to click for ${JSON.stringify(step)}`);
    await settle();
  }

  const open = await evaluate(`!!document.querySelector('[role="dialog"][aria-modal="true"]')`);
  if (screen.sheet && !open) throw new Error("the sheet didn't open");
  // Guards against measuring the login page for a signed-in screen.
  const where = await evaluate("location.pathname");
  if (screen.user && where === "/login") throw new Error("signed out: landed on the login page");

  return {
    async measure(w) {
      await resize(w);
      await sleep(150);
      await still();
      const found = await evaluate(`import("/scripts/audit/page.js").then((m) => m.collect())`);
      if (args.shots) {
        const { data } = await send("Page.captureScreenshot");
        await writeFile(
          path.join(args.shots, `${screen.id}-${mode}-${w}-${theme}.png`),
          Buffer.from(data, "base64")
        );
      }
      return found;
    },
    async close() {
      browser.listeners.delete(sessionId);
      await browser.send("Target.disposeBrowserContext", { browserContextId });
    },
  };
}

async function main() {
  if (!screens.length) throw new Error(`--only ${args.only} matches no screen (see --list)`);
  for (const port of [apiPort, webPort, chromePort]) await assertFree(port);
  if (args.shots) await mkdir(args.shots, { recursive: true });
  const tokens = await startApi();
  await startWeb();
  const browser = await startChrome();

  const loads = screens.flatMap((screen) =>
    modes
      .filter((mode) => !screen.modes || screen.modes.includes(mode))
      .flatMap((mode) => themes.map((theme) => ({ screen, mode, theme })))
  );
  const runs = [];
  const failures = [];
  const attempt = async ({ screen, mode, theme }) => {
    const opened = await openScreen(browser, screen, { mode, theme, width: widths[0], tokens });
    try {
      const measured = [];
      for (const width of widths) {
        measured.push({ screen: screen.id, mode, theme, width, found: await opened.measure(width) });
      }
      return measured;
    } finally {
      await opened.close();
    }
  };
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < loads.length) {
      const load = loads[next++];
      try {
        runs.push(...(await attempt(load).catch(() => attempt(load))));
      } catch (error) {
        failures.push({ screen: load.screen.id, mode: load.mode, theme: load.theme, error: error.message });
      }
      finished += 1;
      if (finished % 20 === 0) console.error(`  ${finished}/${loads.length} loads`);
    }
  };
  // The first load warms Vite up alone.
  const jobs = Math.max(1, Number(args.jobs));
  console.error(`Auditing ${screens.length} screens, ${loads.length} loads…`);
  const warm = await attempt(loads[0]).catch(() => null);
  if (warm) console.error("  app is up");
  await Promise.all(Array.from({ length: jobs }, worker));

  const report = formatReport({ screens, runs, failures });
  console.log(report);
  if (args.out) await writeFile(args.out, `${report}\n`);
  if (failures.length) return 2;
  return runs.some((run) => run.found.length) ? 1 : 0;
}

let code = 2;
try {
  code = await main();
} catch (error) {
  console.error(`Audit could not run: ${error.stack ?? error.message}`);
} finally {
  for (const cleanup of cleanups.reverse()) await Promise.resolve(cleanup()).catch(() => {});
}
process.exit(code);
