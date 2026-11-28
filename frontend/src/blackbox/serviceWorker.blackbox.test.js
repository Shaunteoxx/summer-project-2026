// Black-box tests for public/sw.js: it is run against a stand-in worker scope
// and only what it does to that scope is checked. Expectations: it does push
// only (no fetch caching), and a notification's URL comes from the server and
// resolves against the app's origin.
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { installPush, removePush } from "./_push.js";

const SOURCE = readFileSync(path.resolve(import.meta.dirname, "../../public/sw.js"), "utf8");
const ORIGIN = "https://app.example";

function startWorker({ windows = [] } = {}) {
  const handlers = {};
  const shown = [];
  const openWindow = vi.fn(async () => {});
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    registration: { scope: `${ORIGIN}/`, showNotification: vi.fn(async (title, options) => { shown.push({ title, ...options }); }) },
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow },
    skipWaiting: () => {},
    addEventListener: (type, handler) => { handlers[type] = handler; },
  };
  self.self = self;
  vm.runInNewContext(SOURCE, { self, clients: self.clients, registration: self.registration, URL });
  const dispatch = async (type, event) => {
    const waits = [];
    handlers[type]({ ...event, waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  };
  const push = (payload) => dispatch("push", {
    data: payload === undefined ? null : {
      json: () => JSON.parse(typeof payload === "string" ? payload : JSON.stringify(payload)),
      text: () => (typeof payload === "string" ? payload : JSON.stringify(payload)),
    },
  });
  const tap = async (notification) => {
    const close = vi.fn();
    await dispatch("notificationclick", { notification: { ...notification, close } });
    return close;
  };
  return { handlers, shown, openWindow, push, tap };
}

describe("the service worker", () => {
  it("never intercepts or caches requests", () => {
    const { handlers } = startWorker();
    expect(handlers.fetch).toBeUndefined();
    expect(SOURCE).not.toMatch(/\bcaches\b/);
  });

  it("shows the title and body the server sent", async () => {
    const worker = startWorker();
    await worker.push({ title: "$40.82 to spend today", body: "Have a good one", url: "/" });
    expect(worker.shown).toHaveLength(1);
    expect(worker.shown[0]).toMatchObject({ title: "$40.82 to spend today", body: "Have a good one" });
  });

  it.each([["no data", undefined], ["an empty object", {}], ["text that is not JSON", "hello"]])(
    "still shows a notification for a push with %s",
    async (_, payload) => {
      const worker = startWorker();
      await worker.push(payload);
      expect(worker.shown).toHaveLength(1);
      expect(worker.shown[0].title).toBe("Broke No More");
    },
  );

  it("a tap closes the notification and opens its URL on the app's origin", async () => {
    const worker = startWorker();
    await worker.push({ title: "Reminder", url: "/transactions" });
    const close = await worker.tap(worker.shown[0]);
    expect(close).toHaveBeenCalled();
    expect(worker.openWindow).toHaveBeenCalledWith(`${ORIGIN}/transactions`);
  });

  it("a tap with no URL opens the app", async () => {
    const worker = startWorker();
    await worker.push({ title: "Reminder" });
    await worker.tap(worker.shown[0]);
    expect(worker.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
  });

  it("a tap reuses a window that is already open", async () => {
    const win = { url: `${ORIGIN}/`, focus: vi.fn(async () => win), navigate: vi.fn(async () => win) };
    const worker = startWorker({ windows: [win] });
    await worker.push({ title: "Reminder", url: "/transactions" });
    await worker.tap(worker.shown[0]);
    expect(win.focus).toHaveBeenCalled();
    expect(win.navigate).toHaveBeenCalledWith(`${ORIGIN}/transactions`);
    expect(worker.openWindow).not.toHaveBeenCalled();
  });

  it.each([
    ["an app path", "/", `${ORIGIN}/`],
    ["the app's own full address", `${ORIGIN}/transactions`, `${ORIGIN}/transactions`],
  ])("a tap opens %s", async (_, url, expected) => {
    const worker = startWorker();
    await worker.push({ title: "Reminder", url });
    await worker.tap(worker.shown[0]);
    expect(worker.openWindow).toHaveBeenCalledWith(expected);
  });

  const FOREIGN = [
    ["another site", "https://evil.example/login"],
    ["a protocol-relative address", "//evil.example/login"],
    ["backslashes posing as a path", "/\\evil.example"],
    ["a look-alike host", `${ORIGIN}.evil.example/`],
    ["the same host over http", "http://app.example/"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a data: URL", "data:text/html,hi"],
    ["a malformed URL", "http://["],
    ["a number", 7],
    ["an object", { href: "https://evil.example" }],
  ];

  it.each(FOREIGN)("a tap on %s opens the app's home page instead", async (_, url) => {
    const worker = startWorker();
    await worker.push({ title: "Reminder", url });
    await worker.tap(worker.shown[0]);
    expect(worker.openWindow.mock.calls).toEqual([[`${ORIGIN}/`]]);
  });

  it("a foreign URL sends an open window to the app's home page", async () => {
    const win = { url: `${ORIGIN}/transactions`, focus: vi.fn(async () => win), navigate: vi.fn(async () => win) };
    const worker = startWorker({ windows: [win] });
    await worker.push({ title: "Reminder", url: "https://evil.example/" });
    await worker.tap(worker.shown[0]);
    expect(win.focus).toHaveBeenCalled();
    expect(win.navigate.mock.calls).toEqual([[`${ORIGIN}/`]]);
    expect(worker.openWindow).not.toHaveBeenCalled();
  });
});

describe("registration", () => {
  afterEach(() => { removePush(); document.body.innerHTML = ""; });

  it("the app registers /sw.js when it starts", async () => {
    const device = installPush();
    window.matchMedia ??= (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    document.body.innerHTML = '<div id="root"></div>';
    await import("../main.jsx");
    window.dispatchEvent(new Event("load"));
    await vi.waitFor(() => expect(device.registrations).toContain("/sw.js"));
  });
});
