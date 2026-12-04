// Ticket 91 (ADR 0041): index.html sends Home's first requests before the main
// bundle arrives, and the app takes over their answers.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { startEarlyLoad, takeEarly } from "@/lib/earlyLoad";
import api, { clearToken, getToken, setToken } from "@/api/client";
import { fetchHomeStats, fetchPeriod, fetchStreak } from "@/api/endpoints";

const read = (file) => readFileSync(path.resolve(process.cwd(), file), "utf8");
const INLINE = /<script data-early[^>]*>([\s\S]*?)<\/script>/;
const script = () => read("index.html").match(INLINE)?.[1] ?? "";

const claims = (id) => `x.${btoa(JSON.stringify({ id, exp: 4102444800 }))}.y`;
const reply = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
const NAMES = { period: "/period", homeStats: "/auth/home", streak: "/streak" };
const nameOf = (url) => Object.keys(NAMES).find((n) => String(url).includes(`/api${NAMES[n]}?`));

let network; // vi.fn standing in for fetch
const urls = () => network.mock.calls.map(([url]) => String(url));

/** What the browser does with the tag, before any of the app's code. */
function runInline({ pathname = "/", base = "%VITE_API_URL%" } = {}) {
  new Function("document", "location", script())(
    { currentScript: { getAttribute: () => base } },
    { pathname }
  );
}

beforeEach(() => {
  network = vi.fn(async (url) => reply(200, { from: nameOf(url) }));
  vi.stubGlobal("fetch", network);
  setToken(claims("u1"));
});
afterEach(() => {
  startEarlyLoad("/login"); // forget whatever a test started
  delete window.__bnmEarly;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the app takes over what the page started", () => {
  it("uses the early answers and sends nothing a second time", async () => {
    runInline();
    expect(network).toHaveBeenCalledTimes(3);
    startEarlyLoad("/");
    expect(await takeEarly("period")).toEqual({ from: "period" });
    expect(await takeEarly("homeStats")).toEqual({ from: "homeStats" });
    expect(await takeEarly("streak")).toEqual({ from: "streak" });
    expect(network).toHaveBeenCalledTimes(3);
  });

  it("takes over a request that is still in flight", async () => {
    let answer;
    network.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    runInline();
    startEarlyLoad("/");
    const taken = takeEarly("streak");
    answer(reply(200, { late: true }));
    expect(await taken).toEqual({ late: true });
    expect(network).toHaveBeenCalledTimes(3);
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
    await new Promise((r) => setTimeout(r, 20));
    expect(network).toHaveBeenCalledTimes(3);
  });

  it("a 401 ends the session even if no screen takes the answer", async () => {
    network.mockImplementation(async () => reply(401, { message: "Expired" }));
    window.history.pushState({}, "", "/login"); // jsdom can't navigate away
    runInline();
    startEarlyLoad("/");
    await new Promise((r) => setTimeout(r, 20));
    expect(getToken()).toBeNull();
    expect(network).toHaveBeenCalledTimes(3);
    window.history.pushState({}, "", "/");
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
    const endpoints = env ? await import("@/api/endpoints") : { fetchPeriod, fetchHomeStats, fetchStreak };
    const { localToday } = await import("@/lib/utils");
    const today = localToday();
    await Promise.all([endpoints.fetchPeriod(today), endpoints.fetchHomeStats(today), endpoints.fetchStreak(today)]);
    const app = sent().sort(byUrl);
    network.mockClear();
    runInline({ base: attribute });
    expect(sent().sort(byUrl)).toEqual(app);
    vi.unstubAllEnvs();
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
