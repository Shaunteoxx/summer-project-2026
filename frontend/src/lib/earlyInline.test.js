// Ticket 91 (ADR 0041): index.html sends Home's first requests before the main
// bundle arrives, and the app takes over their answers.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { startEarlyLoad, takeEarly } from "@/lib/earlyLoad";
import { recentRange } from "@/lib/period";
import api, { clearToken, getToken, setToken } from "@/api/client";
import { fetchHomeStats, fetchMe, fetchPeriod, fetchStreak, fetchTransactions } from "@/api/endpoints";
import { AuthProvider, useAuth } from "@/hooks/useAuth";

const read = (file) => readFileSync(path.resolve(process.cwd(), file), "utf8");
const INLINE = /<script data-early[^>]*>([\s\S]*?)<\/script>/;
const script = () => read("index.html").match(INLINE)?.[1] ?? "";

const claims = (id) => `x.${btoa(JSON.stringify({ id, exp: 4102444800 }))}.y`;
const reply = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
const NAMES = { me: "/auth/me", period: "/period", homeStats: "/auth/home", streak: "/streak", transactions: "/transactions" };
const nameOf = (url) => Object.keys(NAMES).find((n) => String(url).split("?")[0].endsWith(`/api${NAMES[n]}`));
const MONTH = { term: null, current: { start: "2026-12-01", end: "2026-12-31" } };
const RANGE = { start: "2026-12-01", end: "2026-12-31" };
// What the API answers by default: the period's carries its window.
const answerFor = (url) => reply(200, nameOf(url) === "period" ? { from: "period", ...MONTH } : { from: nameOf(url) });
// Every request sent so far, by name: one that went out twice shows twice.
const asked = () => urls().map(nameOf).sort();
const AT_ONCE = ["homeStats", "me", "period", "streak"];
// Lets the period's answer arrive, after which the page asks for the list.
const settle = () => new Promise((r) => setTimeout(r, 20));

let network; // vi.fn standing in for fetch
const urls = () => network.mock.calls.map(([url]) => String(url));

/** What the browser does with the tag, before any of the app's code. */
// `chunks` is what the build wrote into <meta name="home-chunks">; returns the
// <link>s the script added to the head.
function runInline({ pathname = "/", base = "%VITE_API_URL%", chunks = "" } = {}) {
  const links = [];
  new Function("document", "location", script())(
    {
      currentScript: { getAttribute: () => base },
      querySelector: (sel) => (sel === 'meta[name="home-chunks"]' ? { content: chunks } : null),
      createElement: () => ({}),
      head: { appendChild: (el) => links.push(el) },
    },
    { pathname }
  );
  return links;
}

beforeEach(() => {
  network = vi.fn(async (url) => answerFor(url));
  vi.stubGlobal("fetch", network);
  setToken(claims("u1"));
});
afterEach(() => {
  startEarlyLoad("/login"); // forget whatever a test started
  delete window.__bnmEarly;
  // Here rather than at a test's end, where a failed expectation would skip it.
  window.history.pushState({}, "", "/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the app takes over what the page started", () => {
  it("uses the early answers and sends nothing a second time", async () => {
    runInline();
    expect(asked()).toEqual(AT_ONCE);
    startEarlyLoad("/");
    expect(await takeEarly("me")).toEqual({ from: "me" });
    expect(await takeEarly("period")).toEqual({ from: "period", ...MONTH });
    expect(await takeEarly("homeStats")).toEqual({ from: "homeStats" });
    expect(await takeEarly("streak")).toEqual({ from: "streak" });
    await settle();
    expect(await takeEarly("transactions", { range: RANGE })).toEqual({ from: "transactions" });
    expect(asked()).toEqual([...AT_ONCE, "transactions"]);
  });

  it("takes over a request that is still in flight", async () => {
    let answer;
    network.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    runInline();
    startEarlyLoad("/");
    const taken = takeEarly("streak");
    answer(reply(200, { late: true }));
    expect(await taken).toEqual({ late: true });
    expect(asked()).toEqual(AT_ONCE);
  });

  it("starts its own when the page started none", () => {
    startEarlyLoad("/");
    expect(urls().map(nameOf)).toEqual(["period", "homeStats", "streak"]);
  });
});

describe("signed out, or another page", () => {
  it("sends nothing early without a token", () => {
    clearToken();
    runInline();
    expect(network).not.toHaveBeenCalled();
    startEarlyLoad("/");
    expect(takeEarly("period")).toBeNull();
  });

  it("sends nothing early away from Home", () => {
    runInline({ pathname: "/tracker" });
    expect(network).not.toHaveBeenCalled();
  });
});

// Ticket 101: the Home chunk and its imports download beside the main bundle.
describe("Home's chunks", () => {
  const CHUNKS = "/assets/HomePage-a.js /assets/card-a.js";
  const preload = (href) => ({ rel: "modulepreload", crossOrigin: "", href });

  it("are preloaded when the page is Home", () => {
    expect(runInline({ chunks: CHUNKS })).toEqual([
      preload("/assets/HomePage-a.js"),
      preload("/assets/card-a.js"),
    ]);
  });

  it("are left alone away from Home and when signed out", () => {
    expect(runInline({ pathname: "/transactions", chunks: CHUNKS })).toEqual([]);
    clearToken();
    expect(runInline({ chunks: CHUNKS })).toEqual([]);
  });

  it("are none where the build wrote none (the dev server)", () => {
    expect(runInline()).toEqual([]);
  });

  it("have a place in index.html ahead of the script that reads it", () => {
    const html = read("index.html");
    const slot = html.indexOf('<meta name="home-chunks" content="" />');
    expect(slot).toBeGreaterThan(-1);
    expect(slot).toBeLessThan(html.search(INLINE));
  });
});

describe("an early request that failed", () => {
  it.each([
    ["a rate limit", () => Promise.resolve(reply(429, { message: "Slow down" }))],
    ["a server error", () => Promise.resolve(reply(500, {}))],
    ["a network failure", () => Promise.reject(new TypeError("offline"))],
  ])("%s is asked again by the app, once, and keeps the session", async (_, fail) => {
    network.mockImplementation(fail);
    runInline();
    startEarlyLoad("/");
    network.mockImplementation(async () => reply(200, { second: true }));
    expect(await takeEarly("period")).toEqual({ second: true });
    expect(urls().filter((u) => nameOf(u) === "period")).toHaveLength(2);
    expect(getToken()).toBe(claims("u1"));
  });

  it("failing again reaches the screen as its own request's failure", async () => {
    network.mockImplementation(async () => reply(429, { message: "Slow down" }));
    runInline();
    startEarlyLoad("/");
    await expect(takeEarly("period")).rejects.toMatchObject({ response: { status: 429 } });
    expect(getToken()).toBe(claims("u1"));
  });

  it("is not asked again until a screen wants it", async () => {
    network.mockImplementation(async () => reply(500, {}));
    runInline();
    startEarlyLoad("/");
    await settle();
    expect(asked()).toEqual(AT_ONCE);
  });

  it("a 401 ends the session even if no screen takes the answer", async () => {
    network.mockImplementation(async () => reply(401, { message: "Expired" }));
    window.history.pushState({}, "", "/login"); // jsdom can't navigate away
    runInline();
    startEarlyLoad("/");
    await new Promise((r) => setTimeout(r, 20));
    expect(getToken()).toBeNull();
    expect(asked()).toEqual(AT_ONCE);
  });

  it("a 401 for a token since replaced leaves the new one alone", async () => {
    network.mockImplementation(async () => reply(401, {}));
    runInline();
    setToken(claims("u2"));
    startEarlyLoad("/");
    await new Promise((r) => setTimeout(r, 20));
    expect(getToken()).toBe(claims("u2"));
  });

  it("gives up on an answer after the client's own timeout", () => {
    vi.useFakeTimers();
    let signal;
    network.mockImplementation((url, init) => {
      signal = init.signal;
      return new Promise(() => {});
    });
    runInline();
    vi.advanceTimersByTime(api.defaults.timeout - 1);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal.aborted).toBe(true);
  });
});

describe("only while it is still the same account's, unchanged answer", () => {
  it("is not handed to another account signed in since the page asked", () => {
    runInline();
    setToken(claims("u2"));
    startEarlyLoad("/");
    expect(takeEarly("period")).toBeNull();
    expect(takeEarly("homeStats")).toBeNull();
  });

  it("is dropped once the app writes anything", async () => {
    runInline();
    startEarlyLoad("/");
    await api.post("/transactions", { amount: 1 });
    expect(takeEarly("period")).toBeNull();
  });

  it("is dropped when it has waited too long since the page asked", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    runInline();
    vi.advanceTimersByTime(10_000);
    startEarlyLoad("/");
    vi.advanceTimersByTime(5_001);
    expect(takeEarly("period")).toBeNull();
  });

  it("is dropped when the local day has changed since the page asked", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59));
    runInline();
    vi.setSystemTime(new Date(2027, 0, 1, 0, 0, 2));
    startEarlyLoad("/");
    expect(takeEarly("period")).toBeNull();
  });
});

// Recent's rows: asked for as soon as the period's answer says which window.
describe("the recent list", () => {
  const listUrls = () => urls().filter((u) => nameOf(u) === "transactions");
  const start = async (period) => {
    if (period) network.mockImplementation(async (url) => (nameOf(url) === "period" ? period : answerFor(url)));
    runInline();
    startEarlyLoad("/");
    await settle();
  };

  it("asks for the window the period answered with", async () => {
    await start();
    expect(listUrls()).toEqual(["/api/transactions?start=2026-12-01&end=2026-12-31"]);
  });

  it("reaches back to the term's start in term mode", async () => {
    await start(reply(200, { ...MONTH, term: { start: "2026-10-01" } }));
    expect(listUrls()).toEqual(["/api/transactions?start=2026-10-01&end=2026-12-31"]);
  });

  it("asks with no range when no window is running", async () => {
    await start(reply(200, { current: null, term: null }));
    expect(listUrls()).toEqual(["/api/transactions"]);
    expect(await takeEarly("transactions", { range: undefined })).toEqual({ from: "transactions" });
  });

  // index.html can't import Home's rule, so it repeats it: this keeps the two
  // the same. A mismatch would only cost a second request (takeEarly hands
  // over a list for the window asked about, nothing else), but would undo 91.
  it.each([
    ["a month", MONTH],
    ["a term", { ...MONTH, term: { start: "2026-10-01" } }],
    ["a term before it loads", { ...MONTH, term: { start: null } }],
    ["no window", { current: null, term: null }],
    ["a window with no end", { term: null, current: { start: "2026-12-01" } }],
  ])("asks for the window Home asks for, with %s", async (_, period) => {
    await start(reply(200, period));
    const range = recentRange(period);
    expect(listUrls()).toEqual([
      range ? `/api/transactions?start=${range.start}&end=${range.end}` : "/api/transactions",
    ]);
  });

  it("asks for no list when the period failed (ADR 0011)", async () => {
    await start(reply(500, {}));
    expect(listUrls()).toEqual([]);
    expect(takeEarly("transactions", { range: undefined })).toBeNull();
  });

  it("is not handed to a screen asking about another window", async () => {
    await start();
    expect(takeEarly("transactions", { range: { start: "2026-11-01", end: "2026-11-30" } })).toBeNull();
    expect(takeEarly("transactions", { range: RANGE })).not.toBeNull();
  });

  it("holds a screen that doesn't know the period yet, rather than let it ask for the wrong rows", async () => {
    await start();
    const held = takeEarly("transactions", { range: undefined, pending: true });
    expect(held).not.toBeNull();
    expect(await takeEarly("transactions", { range: RANGE })).toEqual({ from: "transactions" });
    expect(listUrls()).toHaveLength(1);
  });

  it("is asked again by the app when it failed, keeping the session", async () => {
    network.mockImplementation(async (url) => (nameOf(url) === "transactions" ? reply(429, {}) : answerFor(url)));
    await start();
    network.mockImplementation(async () => reply(200, ["row"]));
    expect(await takeEarly("transactions", { range: RANGE })).toEqual(["row"]);
    expect(listUrls()).toHaveLength(2);
    expect(getToken()).toBe(claims("u1"));
  });

  it("is dropped by a write, and by another account", async () => {
    await start();
    await api.post("/transactions", { amount: 1 });
    expect(takeEarly("transactions", { range: RANGE })).toBeNull();
    await start();
    setToken(claims("u2"));
    expect(takeEarly("transactions", { range: RANGE })).toBeNull();
  });
});

// The account gates every screen, and its hook also keeps the session sliding.
describe("the account", () => {
  const Name = () => createElement("p", null, useAuth().user?.username ?? "nobody");
  const sentTo = (path) => urls().filter((u) => u.endsWith(path)).length;

  it("is taken over, and the session refresh still runs, on load and on return", async () => {
    // Past the halfway point of its lifetime, so the app swaps it.
    const stale = `x.${btoa(JSON.stringify({ id: "u1", exp: Math.floor(Date.now() / 1000) + 60 }))}.y`;
    setToken(stale);
    network.mockImplementation(async (url) =>
      String(url).endsWith("/auth/refresh")
        ? reply(200, { token: stale + "r" })
        : nameOf(url) === "me" ? reply(200, { username: "sam" }) : answerFor(url)
    );
    runInline();
    expect(sentTo("/auth/me")).toBe(1); // by the page, before any of the app ran
    startEarlyLoad("/");
    render(createElement(AuthProvider, null, createElement(Name)));
    expect(await screen.findByText("sam")).toBeInTheDocument();
    expect(sentTo("/auth/me")).toBe(1);
    expect(sentTo("/auth/refresh")).toBe(1);
    expect(getToken()).toBe(stale + "r");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(sentTo("/auth/refresh")).toBe(2));
    expect(sentTo("/auth/me")).toBe(1);
  });
});

// The script can't import the client, so it repeats a little of it. These fail
// when a copy drifts.
describe("the copies in index.html match the client", () => {
  const sent = () =>
    network.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: init.method ?? "GET",
      headers: init.headers,
    }));
  const byUrl = (a, b) => a.url.localeCompare(b.url);

  it.each([
    ["on the same origin", "", "%VITE_API_URL%"],
    ["on its own origin", "https://api.example.com", "https://api.example.com"],
    ["with a trailing slash", "https://api.example.com/", "https://api.example.com/"],
  ])("asks for the same URLs with the same headers, %s", async (_, env, attribute) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 0, 1, 0, 30)); // local date differs from UTC's in Asia
    vi.stubEnv("VITE_API_URL", env);
    vi.resetModules();
    const endpoints = env
      ? await import("@/api/endpoints")
      : { fetchMe, fetchPeriod, fetchHomeStats, fetchStreak, fetchTransactions };
    const { localToday } = await import("@/lib/utils");
    const today = localToday();
    await Promise.all([
      endpoints.fetchMe(),
      endpoints.fetchPeriod(today),
      endpoints.fetchHomeStats(today),
      endpoints.fetchStreak(today),
      endpoints.fetchTransactions(RANGE),
    ]);
    const app = sent().sort(byUrl);
    network.mockClear();
    runInline({ base: attribute });
    await settle();
    expect(sent().sort(byUrl)).toEqual(app);
  });

  it("takes its API base from the build's setting", () => {
    expect(read("index.html")).toMatch(/<script data-early="%VITE_API_URL%">/);
  });

  it("is allowed by the CSP by its hash, without 'unsafe-inline'", () => {
    const csp = JSON.parse(read("vercel.json"))
      .headers.flatMap((h) => h.headers)
      .find((h) => h.key === "Content-Security-Policy").value;
    const scriptSrc = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src "));
    const hash = createHash("sha256").update(script()).digest("base64");
    expect(script()).not.toBe("");
    expect(scriptSrc).toContain(`'sha256-${hash}'`);
    expect(scriptSrc).not.toContain("unsafe-inline");
  });
});
