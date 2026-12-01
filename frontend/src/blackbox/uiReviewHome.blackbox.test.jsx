// Black-box tests for the UI review's Home and Edit Profile changes, written
// from the contract (.scratch/blackbox/ui-review/contract.md, R1–R17) and the
// docs it cites: ADR 0002, 0015, 0019, 0022, GLOSSARY.md, UI_REVIEW #5 and
// #14, tickets 02, 03 and 12. The real app is mounted (providers, router,
// pages) with only the network and the clock replaced.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, within, waitFor, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer, entry } from "./_fakeServer.js";
import { renderAt, setDeviceDate, pageText, settle as appSettles } from "./_app.jsx";
import { fakeLayout } from "./_layout.js";

afterEach(() => { vi.useRealTimers(); });

// Room for a busy machine; neither changes what any test expects.
vi.setConfig({ testTimeout: 30000 });
configure({ asyncUtilTimeout: 5000 });
const settle = (quiet = 500) => appSettles(quiet);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise(() => {});

// ── reading the page ────────────────────────────────────────────────────

const normal = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
// Every element whose whole text is `text` (a string, or an anchored regex):
// "on one line" in jsdom means one element carries all of it.
const elementsReading = (text) =>
  [...document.body.querySelectorAll("*")].filter((e) => (typeof text === "string" ? normal(e.textContent) === text : text.test(normal(e.textContent))));
const expectAnElementReading = (text) => expect(elementsReading(text).length, `no element reads ${text}\n${pageText()}`).toBeGreaterThan(0);
const daysLeftMentions = () => pageText().match(/\d+ days? left/g) ?? [];
const restoresLabel = (re) => screen.getAllByLabelText(re);

// ── fixtures (UI_REVIEW's mockup: 16 Nov, 15 days left in November) ──────

const TODAY = "2026-11-16";
const NOV = (daysLeft = 15, extra = {}) => ({ start: "2026-11-01", end: "2026-11-30", days: 30, savings: 200, savesTotal: 5, daysLeft, funding: null, cycle: null, cycles: null, ...extra });
const novLedger = [entry("a", "2026-11-01", "income", 1050, "Pay"), entry("b", "2026-11-10", "expense", 174.07, "Shoes", { category: "Shopping" })];
const novHome = { periodIncome: 1050, periodExpenses: 174.07, periodSavings: 200, leftToSpend: 675.93 };
const novStreak = (extra = {}) => ({
  hasData: true, hasIncome: true, leftToSpend: 675.93, periodSavings: 200, currentStreak: 8, longestStreak: 26,
  today: { spent: 12.15, budget: 45.87, remaining: 33.72, within: true }, savesLeftThisPeriod: 3, restore: null, ...extra,
});
const monthOpts = ({ displayName, me = {}, home = {}, streak = {}, ...extra } = {}) => ({
  mode: "month", period: NOV(), ledger: novLedger,
  home: { ...novHome, ...(displayName !== undefined ? { displayName } : {}), ...home },
  streak: novStreak(streak),
  me: { ...(displayName !== undefined ? { displayName } : {}), ...me },
  ...extra,
});

// A 14-day period from 10 Nov to 23 Nov: 8 days left on the 16th.
const DAYS = (daysLeft = 8, extra = {}) => ({ id: "p1", start: "2026-11-10", end: "2026-11-23", days: 14, savings: 0, savesTotal: 1, daysLeft, funding: null, cycle: null, cycles: null, ...extra });
const daysOpts = (extra = {}) => ({
  mode: "days", period: DAYS(), ledger: [entry("a", "2026-11-10", "income", 700, "Allowance"), entry("b", "2026-11-12", "expense", 35, "Groceries run")],
  home: { periodIncome: 700, periodExpenses: 35, periodSavings: 0, leftToSpend: 665 },
  streak: { hasData: true, hasIncome: true, leftToSpend: 665, currentStreak: 6, longestStreak: 6, today: { spent: 0, budget: 83.13, remaining: 83.13, within: true }, savesLeftThisPeriod: 1 },
  ...extra,
});

// A six-month allowance from 1 September; November is its third month.
const TERM = { id: "t1", start: "2026-09-01", end: "2027-02-28", months: 6, income: 6000, spent: 2000, saved: 0, left: 4000 };
const CYCLE = (daysLeft = 15) => ({ id: "t1:2", start: "2026-11-01", end: "2026-11-30", days: 30, savings: 0, savesTotal: 3, daysLeft, funding: 1000, cycle: 3, cycles: 6 });
const termOpts = (extra = {}) => ({
  mode: "term", period: CYCLE(), term: TERM,
  ledger: [entry("a", "2026-09-01", "income", 6000, "Allowance for the term"), entry("b", "2026-11-05", "expense", 50, "Textbook")],
  home: { periodIncome: 0, periodFunding: 1000, periodExpenses: 50, periodSavings: 0, leftToSpend: 950 },
  streak: { hasData: true, hasIncome: true, leftToSpend: 950, currentStreak: 12, longestStreak: 12, today: { spent: 0, budget: 63.33, remaining: 63.33, within: true }, savesLeftThisPeriod: 3 },
  ...extra,
});

async function open(route, today, options) {
  setDeviceDate(today);
  const server = makeServer({ today, ...options });
  renderAt(route, server);
  await settle(900);
  return server;
}

// ── greeting (R2, R10) ──────────────────────────────────────────────────

describe("the greeting", () => {
  it("greets a returning user by their display name", async () => {
    await open("/", TODAY, monthOpts({ displayName: "Mei Ling" }));
    expect(screen.getByText("Welcome back, Mei Ling")).toBeInTheDocument();
    expect(screen.queryByText(/Welcome back, shaunteo/)).not.toBeInTheDocument();
  });

  it("falls back to the username when the display name is blank", async () => {
    await open("/", TODAY, monthOpts({ displayName: "" }));
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
  });

  // GUESS: the server trims, so it should never send only spaces; if it does (an old row), the greeting still treats it as blank (R2, R3).
  it("falls back to the username when the display name is only spaces", async () => {
    await open("/", TODAY, monthOpts({ displayName: "   " }));
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(pageText()).not.toMatch(/Welcome back,\s*(Left|$)/);
  });

  // An account from before the field existed has no displayName at all.
  it("falls back to the username for an account with no display name field", async () => {
    await open("/", TODAY, monthOpts());
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
  });

  // Only null, not a number, list or object: ADR 0015 (R3) refuses anything that
  // isn't text with 400, and /me and /home return what was stored (R5).
  it.each([
    ["null", null],
  ])("a display name that is %s falls back to the username", async (_, displayName) => {
    await open("/", TODAY, monthOpts({ displayName }));
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(pageText()).not.toMatch(/null|undefined|\[object Object\]|Welcome back, (42|Mei)/);
  });

  it.each([
    ["Chinese and an emoji", "陈美玲 🐼"],
    ["a skin-toned emoji and an accent", "Zoë 👍🏽"],
    ["right-to-left script", "محمد"],
    ["a family emoji", "👨‍👩‍👧‍👦 Tan"],
  ])("shows %s as typed", async (_, name) => {
    await open("/", TODAY, monthOpts({ displayName: name }));
    expect(screen.getByText(`Welcome back, ${name}`)).toBeInTheDocument();
  });

  it("shows the longest allowed name in full, with nothing cut off", async () => {
    const longest = "陈".repeat(20);
    await open("/", TODAY, monthOpts({ displayName: longest }));
    expect(screen.getByText(`Welcome back, ${longest}`)).toBeInTheDocument();
    expect(pageText()).not.toMatch(/Welcome back, 陈*…/);
  });

  it("welcomes a brand-new user by their display name, without the 'back'", async () => {
    await open("/", TODAY, monthOpts({ displayName: "Mei Ling", ledger: [] }));
    expect(screen.getByText("Welcome, Mei Ling")).toBeInTheDocument();
    expect(screen.queryByText(/Welcome back/)).not.toBeInTheDocument();
  });

  it("welcomes a brand-new user with no display name by their username", async () => {
    await open("/", TODAY, monthOpts({ displayName: "", ledger: [] }));
    expect(screen.getByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(screen.queryByText(/Welcome back/)).not.toBeInTheDocument();
  });

  // GUESS: with the stats down, the account (/me) still carries the display name (R5), so the greeting keeps it.
  it("keeps the display name when the stats request fails", async () => {
    await open("/", TODAY, monthOpts({ displayName: "Mei Ling", me: { newUser: false }, overrides: { fetchHomeStats: async () => { throw new Error("Network Error"); } } }));
    expect(screen.getByText("Welcome back, Mei Ling")).toBeInTheDocument();
  });

  describe("a demo account", () => {
    const demo = (displayName, extra = {}) => monthOpts({ displayName, me: { isDemo: true, username: "demo_ab12cd34ef", demoSampleLoaded: true }, home: { username: "demo_ab12cd34ef" }, ...extra });

    // GUESS: demos follow the same greeting rules (ticket 12: "the demo account ... handle[s] the new field").
    it("with sample data and no display name is welcomed back by its username", async () => {
      await open("/", TODAY, demo(""));
      expect(screen.getByText("Welcome back, demo_ab12cd34ef")).toBeInTheDocument();
    });

    // GUESS: as above.
    it("with a display name is greeted by it", async () => {
      await open("/", TODAY, demo("Visitor"));
      expect(screen.getByText("Welcome back, Visitor")).toBeInTheDocument();
      expect(screen.queryByText(/demo_ab12cd34ef/)).not.toBeInTheDocument();
    });

    // Ticket 12 Comments: a new demo is greeted "Welcome, demo_…" until it sets a name.
    it("with no entries yet is welcomed as new by its username", async () => {
      await open("/", TODAY, demo("", { ledger: [], me: { isDemo: true, username: "demo_ab12cd34ef", demoSampleLoaded: false } }));
      expect(screen.getByText("Welcome, demo_ab12cd34ef")).toBeInTheDocument();
    });
  });
});

describe("the welcome tour's title", () => {
  let restoreLayout;
  beforeEach(() => { restoreLayout = fakeLayout(); });
  afterEach(() => { restoreLayout(); });

  const tourCards = () => screen.queryAllByRole("dialog").filter((d) => /^(\d+ of \d+|Getting Started)/.test(d.textContent));
  const newUser = (displayName) => monthOpts({ displayName, ledger: [], home: { periodIncome: 0, periodExpenses: 0, periodSavings: 0, leftToSpend: 0 }, streak: { hasData: false, hasIncome: false, currentStreak: 0, longestStreak: 0 }, me: { toursOff: false } });

  it.each([
    ["a display name", "Mei Ling", "Welcome, Mei Ling"],
    ["an emoji and non-Latin display name", "陈美玲 🐼", "Welcome, 陈美玲 🐼"],
    ["a blank display name", "", "Welcome, shaunteo"],
    // GUESS: only spaces counts as blank here too (R3).
    ["a display name of only spaces", "   ", "Welcome, shaunteo"],
  ])("uses the same name as the greeting, for %s", async (_, displayName, title) => {
    await open("/", TODAY, newUser(displayName));
    await settle(1000);
    const card = tourCards().find((d) => d.textContent.includes("Welcome,"));
    expect(card, pageText()).toBeTruthy();
    expect(within(card).getByText(title)).toBeInTheDocument();
    expect(screen.getAllByText(title).length).toBeGreaterThanOrEqual(2);
  });
});

// ── header (R12–R14) ────────────────────────────────────────────────────

describe("Home's header", () => {
  it("month mode: the date line says the days left once, with the month's name", async () => {
    await open("/", TODAY, monthOpts());
    expectAnElementReading("16 Nov · 15 days left in November");
    expect(daysLeftMentions()).toEqual(["15 days left"]);
  });

  it("month mode: the old 'Monthly · 1 – 30 Nov' line is gone", async () => {
    await open("/", TODAY, monthOpts());
    expect(pageText()).not.toMatch(/Monthly\s*·/i);
    expect(pageText()).not.toMatch(/1 – 30 Nov/);
  });

  it("month mode: the pace bar's tick keeps its caption", async () => {
    await open("/", TODAY, monthOpts());
    // 15 of November's 30 days have passed by the 16th.
    expect(screen.getByText("50% of the month passed")).toBeInTheDocument();
  });

  it("month mode: no term line", async () => {
    await open("/", TODAY, monthOpts());
    expect(pageText()).not.toMatch(/Month \d+ of \d+/);
  });

  // GUESS: days mode's noun reads "this period" (the contract gives only the month example).
  it("days mode: the date line uses the period's noun, once", async () => {
    await open("/", TODAY, daysOpts());
    expectAnElementReading("16 Nov · 8 days left in this period");
    expect(daysLeftMentions()).toEqual(["8 days left"]);
    expect(pageText()).not.toMatch(/days left in November/);
  });

  // GUESS: the tick's caption follows the period's noun in days mode.
  it("days mode: the tick caption names the period", async () => {
    await open("/", TODAY, daysOpts());
    expect(pageText()).toMatch(/\d+% of the period passed/);
  });

  // GUESS: an allowance's cycle is a calendar month, so its date line names the month.
  it("term mode: the date line names the cycle's month, once", async () => {
    await open("/", TODAY, termOpts());
    expectAnElementReading("16 Nov · 15 days left in November");
    expect(daysLeftMentions()).toEqual(["15 days left"]);
  });

  it("term mode: the 'Allowance · … · Month 3 of 6' line stays", async () => {
    await open("/", TODAY, termOpts());
    expectAnElementReading(/^Allowance · .+ · Month 3 of 6$/);
  });

  it("a brand-new user has no 'days left', and is welcomed as new", async () => {
    await open("/", TODAY, monthOpts({ ledger: [], home: { periodIncome: 0, periodExpenses: 0, periodSavings: 0, leftToSpend: 0 } }));
    expect(screen.getByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(pageText()).not.toMatch(/days? left/);
  });

  it.each([
    ["the last day of November", "2026-11-30", NOV(1), "30 Nov · 1 day left in November"],
    ["the last day of the year", "2026-12-31", NOV(1, { start: "2026-12-01", end: "2026-12-31", days: 31 }), "31 Dec · 1 day left in December"],
    ["the last day of February", "2027-02-28", NOV(1, { start: "2027-02-01", end: "2027-02-28", days: 28 }), "28 Feb · 1 day left in February"],
  ])("1 day left is singular, on %s", async (_, today, period, line) => {
    await open("/", today, monthOpts({ period, ledger: [entry("a", `${today.slice(0, 8)}01`, "income", 900, "Pay")] }));
    expectAnElementReading(line);
    expect(pageText()).not.toMatch(/\b1 days left/);
    expect(daysLeftMentions()).toEqual(["1 day left"]);
  });

  // GUESS: as the days-mode noun above.
  it("days mode on the period's last day says '1 day left'", async () => {
    await open("/", "2026-11-23", daysOpts({ period: DAYS(1) }));
    expectAnElementReading("23 Nov · 1 day left in this period");
    expect(pageText()).not.toMatch(/\b1 days left/);
  });

  it("a period that lapsed claims no days left", async () => {
    const previous = { id: "p0", start: "2026-10-20", end: "2026-11-02", days: 14, savings: 0, savesTotal: 1, daysLeft: 0, funding: null, cycle: null, cycles: null };
    await open("/", TODAY, { mode: "days", period: null, status: "lapsed", previous, ledger: [entry("a", "2026-10-20", "income", 300, "Allowance")], home: { status: "lapsed" } });
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(pageText()).not.toMatch(/\d+ days? left/);
    expect(pageText()).not.toMatch(/Monthly\s*·/i);
  });

  // GUESS: while the stats load, nothing on the header claims a wrong figure or a welcome; once they land, the line appears once.
  it("loading: claims nothing, then shows the date line once", async () => {
    setDeviceDate(TODAY);
    const server = makeServer({ today: TODAY, ...monthOpts() });
    const stats = server.api.fetchHomeStats.getMockImplementation();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.api.fetchHomeStats = vi.fn(async (t) => { await gate; return stats(t); });
    renderAt("/", server);
    await settle(600);
    expect(pageText()).not.toMatch(/Welcome/);
    expect(pageText()).not.toMatch(/\b0 days left|NaN|undefined|null/);
    expect(daysLeftMentions().length).toBeLessThanOrEqual(1);
    release();
    await settle(600);
    expectAnElementReading("16 Nov · 15 days left in November");
    expect(daysLeftMentions()).toEqual(["15 days left"]);
  });

  // GUESS: the noun comes from the budget-period hook (ticket 02); while that loads, a month user never sees another mode's noun.
  it("loading: a slow budget period never flashes the wrong noun", async () => {
    setDeviceDate(TODAY);
    const server = makeServer({ today: TODAY, ...monthOpts() });
    const period = server.api.fetchPeriod.getMockImplementation();
    server.api.fetchPeriod = vi.fn(async (t) => { await delay(500); return period(t); });
    const seen = new Set();
    const observer = new MutationObserver(() => seen.add(pageText()));
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    try {
      renderAt("/", server);
      await settle(900);
    } finally {
      observer.disconnect();
    }
    const views = [...seen];
    expect(views.filter((v) => /days? left in (this period|undefined|null)|left in\s*$/.test(v))).toEqual([]);
    expectAnElementReading("16 Nov · 15 days left in November");
  });
});

// ── streak card (R15–R17) ───────────────────────────────────────────────

describe("the streak card", () => {
  const show = (streak) => open("/", TODAY, monthOpts({ streak }));
  const restore = { date: "2026-11-14", savesLeft: 3, savesTotal: 5, fromPeriod: null, streakAfter: 9 };

  const forecastGone = () => {
    expect(pageText()).not.toMatch(/\/day for the \d+ days? after today/i);
    expect(pageText()).not.toMatch(/days? after today/i);
    expect(screen.queryByRole("link", { name: /Plan with today/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Plan with today/i })).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/Plan with today's budget/i);
    // The card's own "N days left" goes; the date line keeps the only one.
    expect(daysLeftMentions()).toEqual(["15 days left"]);
  };

  it("a streak with restores left: count in words, accessible name, best and next tier on one line", async () => {
    await show({ currentStreak: 8, longestStreak: 26, savesLeftThisPeriod: 3 });
    expectAnElementReading("3 restores left");
    expect(restoresLabel(/^3 of 5 restores left$/).length).toBeGreaterThan(0);
    // Badges every five days (README): 8 days on, Silver comes at 10.
    expectAnElementReading("Best 26 · Silver in 2");
    expect(screen.queryByRole("button", { name: /^Restore$/ })).not.toBeInTheDocument();
    forecastGone();
  });

  it("one restore left is singular", async () => {
    await show({ savesLeftThisPeriod: 1 });
    expectAnElementReading("1 restore left");
    expect(pageText()).not.toMatch(/\b1 restores left/);
    expect(restoresLabel(/^1 of 5 restores? left$/).length).toBeGreaterThan(0);
    forecastGone();
  });

  // GUESS: zero reads "0 restores left" (or "No restores left"); the contract names the state, not its copy.
  it("no restores left", async () => {
    await show({ savesLeftThisPeriod: 0 });
    expectAnElementReading(/^(0|No) restores left$/);
    expect(restoresLabel(/^0 of 5 restores left$/).length).toBeGreaterThan(0);
    forecastGone();
  });

  it("a day to repair shows Restore beside the restores count", async () => {
    await show({ currentStreak: 0, longestStreak: 26, savesLeftThisPeriod: 3, restore });
    expect(screen.getByRole("button", { name: /^Restore/ })).toBeInTheDocument();
    expectAnElementReading("3 restores left");
    expect(restoresLabel(/^3 of 5 restores left$/).length).toBeGreaterThan(0);
    forecastGone();
  });

  it("a best that equals the current streak still reads on one line", async () => {
    await show({ currentStreak: 9, longestStreak: 9 });
    expectAnElementReading("Best 9 · Silver in 1");
    forecastGone();
  });

  // GUESS: with no streak yet the line still reads "Best 0 · Bronze in 5" (first badge at five days, README).
  it("no streak yet", async () => {
    await show({ currentStreak: 0, longestStreak: 0, savesLeftThisPeriod: 5 });
    expectAnElementReading("Best 0 · Bronze in 5");
    expectAnElementReading("5 restores left");
    forecastGone();
  });

  it("the forecast line and Plan link are gone in days and term mode too", async () => {
    for (const [opts, left] of [[daysOpts(), "8 days left"], [termOpts(), "15 days left"]]) {
      await open("/", TODAY, opts);
      expect(pageText()).not.toMatch(/days? after today/i);
      expect(pageText()).not.toMatch(/Plan with today's budget/i);
      expect(daysLeftMentions()).toEqual([left]);
      document.body.innerHTML = "";
      vi.useRealTimers();
    }
  });
});

// ── Edit Profile (R1, R3, R4, R9, R11) ──────────────────────────────────

// One account whose saved display name is shared by /me, Home stats and
// PATCH /api/auth/profile, as on the real server.
function account({ displayName = "", ...extra } = {}) {
  const saved = { displayName };
  const server = makeServer({ today: TODAY, ...monthOpts({ displayName, ...extra }) });
  const me = server.api.fetchMe.getMockImplementation();
  const home = server.api.fetchHomeStats.getMockImplementation();
  server.api.fetchMe = vi.fn(async () => ({ ...(await me()), displayName: saved.displayName }));
  server.api.fetchHomeStats = vi.fn(async (t) => ({ ...(await home(t)), displayName: saved.displayName }));
  server.api.updateProfile = vi.fn(async (changes) => {
    if (typeof changes?.displayName === "string") saved.displayName = changes.displayName.trim();
    return { ...(await me()), ...saved };
  });
  return { server, saved };
}

async function openAccount(route, options) {
  setDeviceDate(TODAY);
  const acct = account(options);
  renderAt(route, acct.server);
  await settle(900);
  return acct;
}

const profileSheet = () => screen.getAllByRole("dialog").find((d) => within(d).queryByRole("heading", { name: "Edit Profile" }));
async function openProfile() {
  fireEvent.click(screen.getByRole("button", { name: /^Edit profile$/i }));
  await settle(500);
  expect(profileSheet(), pageText()).toBeTruthy();
}
const nameField = () => within(profileSheet()).getByLabelText("Display Name");
const usernameField = () => within(profileSheet()).getByLabelText("Username");
const typeName = (value) => fireEvent.change(nameField(), { target: { value } });
const saveButton = () => within(profileSheet()).getByRole("button", { name: /Save/ });
const goHome = async () => {
  fireEvent.click(within(screen.getByRole("navigation")).getByRole("link", { name: "Home" }));
  await settle(700);
};
const sentDisplayName = (server) => server.api.updateProfile.mock.calls.at(-1)?.[0]?.displayName;

describe("Edit Profile", () => {
  it("opens from More with a Username field and a Display Name field", async () => {
    await openAccount("/more", { displayName: "Mei Ling" });
    await openProfile();
    expect(usernameField()).toHaveValue("shaunteo");
    expect(nameField()).toHaveValue("Mei Ling");
    expect(nameField()).not.toBe(usernameField());
  });

  it("an account with no display name shows the field empty", async () => {
    await openAccount("/more", { displayName: "" });
    await openProfile();
    expect(nameField()).toHaveValue("");
    expect(usernameField()).toHaveValue("shaunteo");
  });

  it.each([
    ["21 letters", "a".repeat(21)],
    ["21 wide characters", "陈".repeat(21)],
    ["21 emoji", "🐼".repeat(21)],
    ["21 accented letters (letter + combining accent)", "e\u0301".repeat(21)],
  ])("%s: an inline error, and Save sends nothing", async (_, value) => {
    const { server } = await openAccount("/more", { displayName: "" });
    await openProfile();
    const before = normal(profileSheet().textContent);
    typeName(value);
    await settle(300);
    fireEvent.click(saveButton());
    await settle(400);
    expect(server.api.updateProfile).not.toHaveBeenCalled();
    expect(profileSheet()).toBeTruthy();
    expect(nameField()).toHaveValue(value);
    // GUESS: the inline error marks the field invalid (aria-invalid) and adds a line to the sheet.
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(normal(profileSheet().textContent)).not.toBe(before);
  });

  // GUESS: "the inline error for a display name as typed" (displayNameError's doc comment) shows while typing, before Save is tapped.
  it.fails("the over-cap error shows as you type, before Save", async () => {
    await openAccount("/more", { displayName: "" });
    await openProfile();
    const before = normal(profileSheet().textContent);
    typeName("a".repeat(21));
    await settle(300);
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(normal(profileSheet().textContent)).not.toBe(before);
  });

  // R4: "any single character over 32 code units refused"; R11: the client checks the same rules inline.
  it("one character over 32 code units is refused inline", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    await openProfile();
    typeName("a" + "\u0301".repeat(32));
    await settle(300);
    fireEvent.click(saveButton());
    await settle(400);
    expect(server.api.updateProfile).not.toHaveBeenCalled();
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
  });

  it("a pasted name thousands of characters long is refused inline", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    await openProfile();
    typeName("x".repeat(5000));
    await settle(300);
    fireEvent.click(saveButton());
    await settle(400);
    expect(server.api.updateProfile).not.toHaveBeenCalled();
  });

  it.each([
    ["20 family emoji", "👨‍👩‍👧‍👦".repeat(20)],
    ["20 skin-toned emoji", "👍🏽".repeat(20)],
    ["20 wide characters", "陈".repeat(20)],
    ["20 accented letters (letter + combining accent)", "e\u0301".repeat(20)],
    ["20 letters", "a".repeat(20)],
  ])("%s are allowed and sent as typed", async (_, value) => {
    const { server } = await openAccount("/more", { displayName: "" });
    await openProfile();
    typeName(value);
    await settle(300);
    expect(nameField()).not.toHaveAttribute("aria-invalid", "true");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    expect(sentDisplayName(server)).toBe(value);
  });

  it("saving sends the display name trimmed", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    await openProfile();
    typeName("  Mei Ling  ");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    expect(sentDisplayName(server)).toBe("Mei Ling");
  });

  // GUESS: the cap applies after trimming (R3: "It is trimmed, and capped").
  it("spaces around a 20-character name don't count against the cap", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    await openProfile();
    typeName(`  ${"a".repeat(20)}  `);
    await settle(300);
    expect(nameField()).not.toHaveAttribute("aria-invalid", "true");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    expect(sentDisplayName(server)).toBe("a".repeat(20));
  });

  // R6: the display name never replaces the username.
  it("setting a display name leaves the username as it was", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    await openProfile();
    typeName("Mei Ling");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    const sent = server.api.updateProfile.mock.calls[0][0];
    expect(sent.username === undefined || sent.username === "shaunteo", JSON.stringify(sent)).toBe(true);
  });

  it("after saving, Home greets by the new name without a reload", async () => {
    const { server } = await openAccount("/", { displayName: "" });
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("link", { name: "More" }));
    await settle(700);
    await openProfile();
    typeName("Mei Ling");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    await settle(600);
    await goHome();
    expect(screen.getByText("Welcome back, Mei Ling")).toBeInTheDocument();
    expect(screen.queryByText("Welcome back, shaunteo")).not.toBeInTheDocument();
  });

  it.each([
    ["clearing it", ""],
    ["only spaces", "   "],
  ])("%s sends a blank name and Home goes back to the username", async (_, value) => {
    const { server } = await openAccount("/", { displayName: "Mei Ling" });
    expect(screen.getByText("Welcome back, Mei Ling")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("link", { name: "More" }));
    await settle(700);
    await openProfile();
    typeName(value);
    await settle(200);
    expect(nameField()).not.toHaveAttribute("aria-invalid", "true");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    expect(sentDisplayName(server)).toBe("");
    await settle(600);
    await goHome();
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(screen.queryByText(/Mei Ling/)).not.toBeInTheDocument();
  });

  it.each([
    ["a server error (500)", 500, {}],
    ["a refusal (400)", 400, { message: "Display name must be 20 characters or fewer" }],
  ])("%s shows an error and keeps what was typed", async (_, status, data) => {
    const { server } = await openAccount("/more", { displayName: "" });
    server.api.updateProfile = vi.fn(async () => { throw Object.assign(new Error("Request failed"), { response: { status, data } }); });
    await openProfile();
    const before = pageText();
    typeName("Mei Ling");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    await settle(500);
    // GUESS: the sheet stays open so the typed name is kept, and an error appears (toast or inline).
    expect(profileSheet(), pageText()).toBeTruthy();
    expect(nameField()).toHaveValue("Mei Ling");
    expect(pageText()).not.toBe(before);
    expect(pageText()).toMatch(/couldn.t|could not|try again|went wrong|failed|error|20 characters/i);
  });

  // GUESS: a 400's own message is what the user sees (R11: the server is the one that counts).
  it("a 400 shows the server's reason", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    const reason = "Display name must be 20 characters or fewer";
    server.api.updateProfile = vi.fn(async () => { throw Object.assign(new Error("Request failed"), { response: { status: 400, data: { message: reason } } }); });
    await openProfile();
    typeName("Mei Ling");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    await settle(500);
    expect(pageText()).toContain(reason);
  });

  it("a failed save doesn't change the greeting", async () => {
    const { server } = await openAccount("/", { displayName: "" });
    server.api.updateProfile = vi.fn(async () => { throw Object.assign(new Error("Request failed"), { response: { status: 500, data: {} } }); });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("link", { name: "More" }));
    await settle(700);
    await openProfile();
    typeName("Mei Ling");
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledTimes(1));
    await settle(500);
    await goHome();
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
  });

  it("double-tapped Save sends once", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    server.api.updateProfile = vi.fn(never);
    await openProfile();
    typeName("Mei Ling");
    const target = saveButton();
    fireEvent.click(target);
    fireEvent.click(target);
    await settle(100);
    if (target.isConnected) fireEvent.click(target);
    await settle(400);
    expect(server.api.updateProfile).toHaveBeenCalledTimes(1);
  });

  it("after a failed save, Save can be sent again", async () => {
    const { server } = await openAccount("/more", { displayName: "" });
    server.api.updateProfile = vi.fn(async () => { throw Object.assign(new Error("Network Error"), { response: undefined }); });
    await openProfile();
    typeName("Mei Ling");
    fireEvent.click(saveButton());
    await settle(500);
    fireEvent.click(saveButton());
    await settle(500);
    expect(server.api.updateProfile).toHaveBeenCalledTimes(2);
    expect(sentDisplayName(server)).toBe("Mei Ling");
  });
});
