// Ticket 59 (P1): Home's independent requests start when the app starts, in
// parallel with /auth/me and the page chunk, instead of after each one lands.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const fetchPeriod = vi.fn();
const fetchHomeStats = vi.fn();
const fetchStreak = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchPeriod: (...a) => fetchPeriod(...a),
  fetchHomeStats: (...a) => fetchHomeStats(...a),
  fetchStreak: (...a) => fetchStreak(...a),
}));
let day = "2026-12-02";
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => day,
}));

import { startEarlyLoad, takeEarly } from "@/lib/earlyLoad";
import api, { clearToken, setToken } from "@/api/client";

beforeEach(() => {
  day = "2026-12-02";
  vi.useFakeTimers({ toFake: ["Date"] });
  fetchPeriod.mockResolvedValue({ mode: "month" });
  fetchHomeStats.mockResolvedValue({ username: "sam" });
  fetchStreak.mockResolvedValue({ hasData: true });
});
afterEach(() => {
  vi.useRealTimers();
  startEarlyLoad("/login"); // forget whatever a test started
});

describe("starting early", () => {
  it("starts the period, the home figures and the streak at once when signed in on Home", async () => {
    setToken("a-token");
    startEarlyLoad("/");
    expect(fetchPeriod).toHaveBeenCalledExactlyOnceWith("2026-12-02");
    expect(fetchHomeStats).toHaveBeenCalledExactlyOnceWith("2026-12-02");
    expect(fetchStreak).toHaveBeenCalledExactlyOnceWith("2026-12-02");
    expect(await takeEarly("period")).toEqual({ mode: "month" });
    expect(await takeEarly("homeStats")).toEqual({ username: "sam" });
    expect(await takeEarly("streak")).toEqual({ hasData: true });
  });

  it("hands each request over once; a retry asks the server again", () => {
    setToken("a-token");
    startEarlyLoad("/");
    expect(takeEarly("streak")).not.toBeNull();
    expect(takeEarly("streak")).toBeNull();
  });

  it("starts nothing when signed out", () => {
    startEarlyLoad("/");
    expect(fetchPeriod).not.toHaveBeenCalled();
    expect(takeEarly("period")).toBeNull();
  });

  it("starts nothing away from Home", () => {
    setToken("a-token");
    startEarlyLoad("/tracker");
    expect(fetchPeriod).not.toHaveBeenCalled();
    expect(takeEarly("period")).toBeNull();
  });

  it("lets go of an answer nobody asked for within 15 seconds", () => {
    setToken("a-token");
    startEarlyLoad("/");
    vi.advanceTimersByTime(15_001);
    expect(takeEarly("period")).toBeNull();
  });
});

describe("failures pass through unchanged", () => {
  it("a rate limit reaches whoever takes it with its status, and nothing goes unhandled", async () => {
    const limited = Object.assign(new Error("429"), { response: { status: 429 } });
    fetchPeriod.mockRejectedValue(limited);
    setToken("a-token");
    startEarlyLoad("/");
    await expect(takeEarly("period")).rejects.toBe(limited);
  });

  it("a failure nobody takes does not raise an unhandled rejection", async () => {
    const seen = vi.fn();
    process.on("unhandledRejection", seen);
    fetchStreak.mockRejectedValue(new Error("offline"));
    setToken("a-token");
    startEarlyLoad("/");
    await new Promise((r) => setTimeout(r, 20));
    process.off("unhandledRejection", seen);
    expect(seen).not.toHaveBeenCalled();
  });
});

// An answer belongs to the account, the moment and the data it was asked about.
describe("only while it is still the same account's, unchanged answer", () => {
  it("is dropped when the token is cleared (sign-out, or a 401)", () => {
    setToken("token-a");
    startEarlyLoad("/");
    clearToken();
    expect(takeEarly("period")).toBeNull();
  });

  it("is not handed to someone who signed in without a reload", () => {
    setToken("token-a");
    startEarlyLoad("/");
    clearToken();
    setToken("token-b");
    expect(takeEarly("homeStats")).toBeNull();
    expect(takeEarly("streak")).toBeNull();
  });

  it("is not a rejection for the next account to read as its own failure", async () => {
    fetchPeriod.mockRejectedValue(Object.assign(new Error("401"), { response: { status: 401 } }));
    setToken("token-a");
    startEarlyLoad("/");
    clearToken();
    setToken("token-b");
    expect(takeEarly("period")).toBeNull();
  });

  it("is dropped once the app writes anything, such as a first entry", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => "{}" })));
    setToken("token-a");
    startEarlyLoad("/");
    await api.post("/transactions", { amount: 1 });
    expect(takeEarly("streak")).toBeNull();
    expect(takeEarly("homeStats")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("survives a read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => "{}" })));
    setToken("token-a");
    startEarlyLoad("/");
    await api.get("/transactions");
    expect(takeEarly("streak")).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it("survives the sliding session refresh, which changes no data", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => "{}" })));
    setToken("token-a");
    startEarlyLoad("/");
    await api.post("/auth/refresh");
    expect(takeEarly("streak")).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it("is dropped when the local day changes", () => {
    setToken("token-a");
    startEarlyLoad("/");
    day = "2026-12-03";
    expect(takeEarly("period")).toBeNull();
  });

  it("keeps a refreshed token of the same account", () => {
    const claims = (id) => `x.${btoa(JSON.stringify({ id, exp: 4102444800 }))}.y`;
    setToken(claims("u1"));
    startEarlyLoad("/");
    setToken(claims("u1") + "r"); // the sliding refresh swaps the token, not the account
    expect(takeEarly("period")).not.toBeNull();
  });
});
