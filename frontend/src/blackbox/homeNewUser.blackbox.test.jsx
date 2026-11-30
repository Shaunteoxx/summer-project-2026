// New user vs empty this period (GLOSSARY.md, ADR 0002, finding #13).
//
// Home used to decide someone was new from the current budget period alone,
// so on the first day of any period with nothing logged yet it greeted a user
// with months of history as new: "Welcome", "Nothing Logged Yet", the welcome
// tour. A new user has never logged an entry; a returning user whose period
// is empty gets the normal page and one line in Recent saying so.
//
// Black-box: the real app against a fake API that answers as the backend does
// (see _fakeServer.js), including which of the two a user is.
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer, entry } from "./_fakeServer.js";
import { renderAt, setDeviceDate, pageText, settle as appSettles } from "./_app.jsx";

afterEach(() => { vi.useRealTimers(); });

// Room for a busy machine; neither changes what any test expects.
vi.setConfig({ testTimeout: 20000 });
configure({ asyncUtilTimeout: 5000 });
const settle = (quiet = 400) => appSettles(quiet);
// How long the fake server takes to answer, not a wait for the app.
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const open = async (today, options) => {
  setDeviceDate(today);
  const server = makeServer({ today, ...options });
  renderAt("/", server);
  await screen.findByText(/Welcome/);
  // Let every request the page fired settle before reading it.
  await settle();
  return server;
};

const month = (start, end, days, daysLeft) => ({ start, end, days, savings: 0, savesTotal: 3, daysLeft, funding: null, cycle: null, cycles: null });
const zeroHome = { periodIncome: 0, periodExpenses: 0, periodSavings: 0, leftToSpend: 0 };
const quietStreak = { hasIncome: false, currentStreak: 0, longestStreak: 12 };

// Months of history, all of it before March.
const februaryLedger = [
  entry("a", "2026-02-01", "income", 900, "Allowance"),
  entry("b", "2026-02-14", "expense", 35, "Groceries run"),
  entry("c", "2026-02-28", "expense", 12, "Bubble tea"),
];

const monthOpts = (extra = {}) => ({ mode: "month", period: month("2026-03-01", "2026-03-31", 31, 31), ledger: februaryLedger, home: zeroHome, streak: quietStreak, ...extra });

// A 14-day period started this morning, after one that ran to yesterday.
const freshDays = { id: "p2", start: "2026-03-10", end: "2026-03-23", days: 14, savings: 0, savesTotal: 1, daysLeft: 14, funding: null, cycle: null, cycles: null };
const daysLedger = [
  entry("a", "2026-02-24", "income", 700, "Allowance"),
  entry("b", "2026-03-05", "expense", 35, "Groceries run"),
];
const daysOpts = (extra = {}) => ({ mode: "days", period: freshDays, ledger: daysLedger, home: zeroHome, streak: quietStreak, previous: { id: "p1", start: "2026-02-24", end: "2026-03-09", days: 14 }, ...extra });

// A six-month allowance term from 1 January; March is its third cycle.
const cycle3 = { id: "t1:2", start: "2026-03-01", end: "2026-03-31", days: 31, savings: 0, savesTotal: 3, daysLeft: 31, funding: 1000, cycle: 3, cycles: 6 };
const term = { id: "t1", start: "2026-01-01", end: "2026-06-30", months: 6, income: 6000, spent: 2000, saved: 0, left: 4000 };
const termLedger = [
  entry("a", "2026-01-01", "income", 6000, "Allowance for the term"),
  entry("b", "2026-01-15", "expense", 1000, "January rent"),
  entry("c", "2026-02-15", "expense", 988, "February rent"),
  entry("d", "2026-02-28", "expense", 12, "Bubble tea"),
];
const termOpts = (extra = {}) => ({ mode: "term", period: cycle3, term, ledger: termLedger, home: { periodIncome: 0, periodFunding: 1000, periodExpenses: 0, periodSavings: 0, leftToSpend: 1000 }, streak: { hasIncome: true, leftToSpend: 1000, currentStreak: 59, longestStreak: 59, today: { spent: 0, budget: 32.26, remaining: 32.26, within: true }, savesLeftThisPeriod: 3 }, ...extra });

const notTreatedAsNew = () => {
  expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
  expect(screen.queryByText("Nothing Logged Yet"), pageText()).not.toBeInTheDocument();
  expect(screen.queryByText(/Add Your First Entry/)).not.toBeInTheDocument();
  expect(pageText()).not.toMatch(/Set Up in \w+ Steps/);
};

describe("a returning user on the first day of a budget period with no entries", () => {
  it("month mode: welcomed back to the normal page, with Recent saying the month is empty", async () => {
    await open("2026-03-01", monthOpts());
    notTreatedAsNew();
    expect(screen.getByText("Left to Spend This Month")).toBeInTheDocument();
    expect(pageText()).toContain("31 days left");
    expect(screen.getByText("Reserved")).toBeInTheDocument();
    expect(screen.getByText("Recent")).toBeInTheDocument();
    expect(screen.getByText("Nothing logged this month yet.")).toBeInTheDocument();
    // Recent stays scoped to the month being budgeted.
    expect(screen.queryByText("Bubble tea")).not.toBeInTheDocument();
  });

  it("days mode: welcomed back, with Recent saying the period is empty", async () => {
    await open("2026-03-10", daysOpts());
    notTreatedAsNew();
    expect(screen.getByText("Left to Spend This Period")).toBeInTheDocument();
    expect(pageText()).toContain("14 days left");
    expect(screen.getByText("Nothing logged this period yet.")).toBeInTheDocument();
    expect(screen.queryByText("Groceries run")).not.toBeInTheDocument();
  });

  it("term mode: welcomed back to the funded month, with Recent listing the term's latest entries", async () => {
    await open("2026-03-01", termOpts());
    notTreatedAsNew();
    expect(screen.getByText("Left to Spend This Month")).toBeInTheDocument();
    expect(pageText()).toContain("Month 3 of 6");
    expect(pageText()).toMatch(/59\s*days on budget/);
    expect(screen.getByText("Bubble tea")).toBeInTheDocument();
    expect(screen.queryByText("Nothing logged this cycle yet.")).not.toBeInTheDocument();
  });
});

describe("calendar edges", () => {
  it("a days period that began last month and has nothing in it yet is empty this period", async () => {
    const straddling = { ...freshDays, start: "2026-02-26", end: "2026-03-11", daysLeft: 11 };
    await open("2026-03-01", daysOpts({ period: straddling, ledger: [entry("a", "2026-02-10", "income", 700, "Allowance")] }));
    notTreatedAsNew();
    expect(screen.getByText("Nothing logged this period yet.")).toBeInTheDocument();
  });

  it("a days period that began last month with entries in it lists them, with no empty line", async () => {
    const straddling = { ...freshDays, start: "2026-02-26", end: "2026-03-11", daysLeft: 11 };
    await open("2026-03-01", daysOpts({ period: straddling, ledger: [entry("a", "2026-02-27", "expense", 6, "Kaya toast")], home: { periodIncome: 0, periodExpenses: 6, periodSavings: 0, leftToSpend: -6 } }));
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(screen.getByText("Kaya toast")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing logged this/)).not.toBeInTheDocument();
  });

  it("1 January, after a December of entries, is a new month and not a new user", async () => {
    await open("2027-01-01", monthOpts({
      period: month("2027-01-01", "2027-01-31", 31, 31),
      ledger: [entry("a", "2026-12-01", "income", 900, "Allowance"), entry("b", "2026-12-31", "expense", 18, "Countdown supper")],
    }));
    notTreatedAsNew();
    expect(pageText()).toContain("1 Jan · 31 days left in January");
    expect(screen.getByText("Nothing logged this month yet.")).toBeInTheDocument();
    expect(screen.queryByText("Countdown supper")).not.toBeInTheDocument();
  });

  it("a term cycle that opens on 1 January is a new cycle, not a new user", async () => {
    const winterTerm = { id: "t2", start: "2026-09-01", end: "2027-02-28", months: 6, income: 6000, spent: 3900, saved: 0, left: 2100 };
    const january = { ...cycle3, id: "t2:4", start: "2027-01-01", end: "2027-01-31", cycle: 5, funding: 1050 };
    await open("2027-01-01", termOpts({
      period: january,
      term: winterTerm,
      ledger: [entry("a", "2026-09-01", "income", 6000, "Allowance for the term"), entry("b", "2026-12-20", "expense", 40, "Christmas gifts")],
      home: { periodIncome: 0, periodFunding: 1050, periodExpenses: 0, periodSavings: 0, leftToSpend: 1050 },
    }));
    notTreatedAsNew();
    expect(pageText()).toContain("Month 5 of 6");
    expect(screen.getByText("Christmas gifts")).toBeInTheDocument();
    expect(screen.queryByText("Nothing logged this cycle yet.")).not.toBeInTheDocument();
  });
});

describe("a new user", () => {
  it("on the 1st of a month is still welcomed as new", async () => {
    await open("2026-03-01", monthOpts({ ledger: [] }));
    expect(screen.getByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(screen.getByText("Nothing Logged Yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add Your First Entry/ })).toBeInTheDocument();
    expect(screen.queryByText(/Nothing logged this/)).not.toBeInTheDocument();
  });

  it("with accounts and a transfer but no entries is still new", async () => {
    const accounts = [
      { id: "acc1", name: "Bank", color: "#3b82f6", archived: false },
      { id: "acc2", name: "Cash", color: "#22c55e", archived: false },
    ];
    await open("2026-03-10", monthOpts({
      period: month("2026-03-01", "2026-03-31", 31, 22),
      ledger: [],
      me: { accounts },
      overrides: { fetchTransfers: async () => [{ _id: "x1", from: "acc1", to: "acc2", amount: 50, date: "2026-03-05T00:00:00.000Z" }] },
    }));
    expect(screen.getByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(screen.getByText("Nothing Logged Yet")).toBeInTheDocument();
  });
});

describe("the welcome tour", () => {
  const WELCOME = /works out what you can spend each day/;

  it("plays for a new user", async () => {
    await open("2026-03-01", monthOpts({ ledger: [], me: { toursOff: false } }));
    await settle(900);
    expect(pageText()).toMatch(WELCOME);
  });

  it("never plays for a returning user on the first day of an empty period", async () => {
    for (const [today, opts] of [["2026-03-01", monthOpts], ["2026-03-10", daysOpts], ["2026-03-01", termOpts]]) {
      const view = await (async () => {
        await open(today, opts({ me: { toursOff: false } }));
        await settle(900);
        return pageText();
      })();
      expect(view, `${opts.name} on ${today}`).not.toMatch(WELCOME);
      document.body.innerHTML = "";
      vi.useRealTimers();
    }
  });
});

describe("states", () => {
  it("not loaded yet: nothing claims the user is new or the period empty", async () => {
    setDeviceDate("2026-03-01");
    renderAt("/", makeServer({ today: "2026-03-01", ...monthOpts({ me: { toursOff: false } }), overrides: { fetchHomeStats: () => new Promise(() => {}) } }));
    await settle(1200);
    expect(pageText()).not.toMatch(/Welcome|Nothing Logged Yet|Nothing logged this|Add Your First Entry/);
    expect(pageText()).not.toMatch(WELCOME_TOUR);
  });

  it("request failed: a returning user's failed stats on an empty month isn't taken for a new user", async () => {
    await open("2026-03-01", monthOpts({ me: { toursOff: false }, overrides: { fetchHomeStats: async () => { throw new Error("Network Error"); } } }));
    await settle(900);
    expect(screen.getByRole("heading", { name: "Couldn't Load Your Stats" })).toBeInTheDocument();
    expect(screen.queryByText("Nothing Logged Yet"), pageText()).not.toBeInTheDocument();
    expect(screen.queryByText(/Add Your First Entry/)).not.toBeInTheDocument();
    expect(screen.queryByText("Welcome, shaunteo")).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(WELCOME_TOUR);
  });

  const statsDown = async () => { throw new Error("Network Error"); };

  it("request failed: a brand-new user is still greeted as new, from the account's own flag", async () => {
    await open("2026-03-01", monthOpts({ ledger: [], me: { newUser: true, toursOff: false }, overrides: { fetchHomeStats: statsDown } }));
    await settle(900);
    expect(screen.getByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(screen.queryByText("Welcome back, shaunteo")).not.toBeInTheDocument();
    // Only the greeting changes: the failed-stats block stays, with no welcome
    // tour and no onboarding.
    expect(screen.getByRole("heading", { name: "Couldn't Load Your Stats" })).toBeInTheDocument();
    expect(screen.queryByText("Nothing Logged Yet"), pageText()).not.toBeInTheDocument();
    expect(screen.queryByText(/Add Your First Entry/)).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(WELCOME_TOUR);
  });

  it("request failed: a returning user is still welcomed back", async () => {
    await open("2026-03-01", monthOpts({ me: { newUser: false }, overrides: { fetchHomeStats: statsDown } }));
    await settle(900);
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
  });

  it("stats loaded: the stats flag wins over a stale account flag", async () => {
    // The account's flag is read once per app load, so it can still say new
    // after a first entry.
    await open("2026-03-01", monthOpts({ me: { newUser: true } }));
    await settle(900);
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
  });

  // Seen in the real app: Home asks for Recent once before the period has
  // loaded (no range, which the API reads as this calendar month) and again
  // with the period's range. Whichever answer lands last used to win, so a
  // slow first answer put the last period's entries under "Nothing logged
  // this period yet."
  it("not loaded yet: a list asked for before the period loaded never replaces the period's own", async () => {
    await open("2026-03-10", daysOpts({
      overrides: {
        fetchPeriod: async () => {
          await delay(200);
          return { mode: "days", status: "active", current: freshDays, previous: null, history: [freshDays], term: null, terms: [] };
        },
        fetchTransactions: async (params) => {
          const rows = daysLedger.filter((t) => !params?.start || (t.date.slice(0, 10) >= params.start && t.date.slice(0, 10) <= params.end));
          if (!params?.start) await delay(700);
          return [...rows].reverse();
        },
      },
    }));
    await settle(900);
    expect(screen.getByText("Nothing logged this period yet.")).toBeInTheDocument();
    expect(screen.queryByText("Groceries run"), pageText()).not.toBeInTheDocument();
  });

  it("request failed: a failed Recent list doesn't claim the period is empty", async () => {
    await open("2026-03-10", monthOpts({
      period: month("2026-03-01", "2026-03-31", 31, 22),
      ledger: [...februaryLedger, entry("d", "2026-03-04", "expense", 9, "Chicken rice")],
      home: { periodIncome: 0, periodExpenses: 9, periodSavings: 0, leftToSpend: -9 },
      overrides: { fetchTransactions: async () => { throw new Error("Network Error"); } },
    }));
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing logged this/)).not.toBeInTheDocument();
  });
});

const WELCOME_TOUR = /works out what you can spend each day/;
