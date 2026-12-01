// Black-box tests for the UI review's other screens: the Tracker and Stats
// calendar, Friends, Plan, More, the Budget Period sheet, Login and the setup
// checklist. Expectations come from .scratch/blackbox/ui-review/contract.md
// (R37–R48) and the docs it cites (UI_REVIEW #7, #8, #16, #18; ADR 0006, 0014,
// 0017, 0020; GLOSSARY.md; tickets 06–11, 16, 41). A line marked GUESS is one
// where those docs are silent.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, waitFor, within, cleanup, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer, entry } from "./_fakeServer.js";
import { renderAt, setDeviceDate, pageText, settle as appSettles } from "./_app.jsx";
import { fakeLayout } from "./_layout.js";

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

// Room for a busy machine; neither changes what any test expects.
vi.setConfig({ testTimeout: 30000 });
configure({ asyncUtilTimeout: 5000 });
const settle = (quiet = 500) => appSettles(quiet);
const never = () => new Promise(() => {});
const refusal = (status, message) => async () => {
  throw Object.assign(new Error("Request failed"), { response: status ? { status, data: { message } } : undefined });
};
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const NONSENSE = /NaN|undefined|Infinity|null%/;

async function open(route, today, options = {}, { signedIn = true, tweak } = {}) {
  setDeviceDate(today);
  const server = makeServer({ today, ...options });
  if (tweak) tweak(server);
  renderAt(route, server);
  if (!signedIn) localStorage.clear();
  await settle(900);
  return server;
}

// ── fixtures ────────────────────────────────────────────────────────────

const pad = (n) => String(n).padStart(2, "0");
const cents = (n) => Math.round(n * 100) / 100;
const lastDayOf = (ymd) => {
  const [y, m] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

// A month-mode account on `today`, every endpoint agreeing with `ledger`: the
// streak's per-day figures are the ledger's spending against `budget` a day,
// from day `budgetFrom` of the month to today.
function monthOf(today, ledger, { budget = 30, budgetFrom = 1 } = {}) {
  const ym = today.slice(0, 7);
  const last = lastDayOf(today);
  const todayDay = Number(today.slice(8, 10));
  const inMonth = ledger.filter((t) => t.date.slice(0, 7) === ym);
  const sum = (rows) => cents(rows.reduce((s, t) => s + t.amount, 0));
  const spentOn = (d) => sum(inMonth.filter((t) => t.type === "expense" && t.date.slice(0, 10) === d));
  const income = sum(inMonth.filter((t) => t.type === "income"));
  const expenses = sum(inMonth.filter((t) => t.type === "expense"));
  const periodDays = [];
  for (let d = budgetFrom; d <= todayDay; d++) {
    const date = `${ym}-${pad(d)}`;
    const spent = spentOn(date);
    periodDays.push({ date, spent, budget, status: spent > budget ? "break" : "win" });
  }
  const todaySpent = spentOn(today);
  const left = cents(income - expenses);
  return {
    mode: "month",
    period: { start: `${ym}-01`, end: `${ym}-${pad(last)}`, days: last, savings: 0, savesTotal: 3, daysLeft: last - todayDay + 1, funding: null, cycle: null, cycles: null },
    ledger,
    home: { periodIncome: income, periodExpenses: expenses, periodSavings: 0, leftToSpend: left },
    streak: {
      hasData: ledger.length > 0, hasIncome: income > 0, leftToSpend: left, periodSavings: 0, currentStreak: 3, longestStreak: 3,
      today: { spent: todaySpent, budget, remaining: cents(budget - todaySpent), within: todaySpent <= budget },
      savesLeftThisPeriod: 3, periodDays, last7: [],
    },
  };
}

const MAR10 = "2026-03-10";
// 2 Mar is over its $30 budget ($39.80 over two entries), 3 Mar is a $0 day,
// 5 Mar is within it ($4.50, one entry).
const marchLedger = [
  entry("i1", "2026-03-01", "income", 900, "Allowance"),
  entry("l1", "2026-03-02", "expense", 30, "Lunch"),
  entry("k1", "2026-03-02", "expense", 9.8, "Kopi"),
  entry("b1", "2026-03-05", "expense", 4.5, "Bus", { category: "Transport" }),
];
const febLedger = [entry("f1", "2026-02-02", "income", 800, "Old pay"), entry("f2", "2026-02-20", "expense", 15, "Last month's lunch")];

// ── calendar helpers ────────────────────────────────────────────────────

const DAY_LABEL = /^\d{1,2} [A-Z][a-z]{2}\b/;
const dayCells = () => screen.queryAllByRole("button").filter((b) => DAY_LABEL.test(b.getAttribute("aria-label") ?? ""));
const labelOf = (el) => el.getAttribute("aria-label") ?? "";
const findCell = (day) => dayCells().filter((b) => {
  const label = labelOf(b);
  return label === day || label.startsWith(`${day}:`) || label.startsWith(`${day},`);
});
const cellFor = (day) => {
  const found = findCell(day);
  expect(found, `one calendar cell for ${day}`).toHaveLength(1);
  return found[0];
};
const tapDay = async (day) => { fireEvent.click(cellFor(day)); await settle(300); };
const strip = () => screen.getByTestId("day-strip");
// Its pieces of text joined with spaces, as they read: textContent alone runs
// "$39.80" into "2 entries".
const stripText = () => {
  const walker = document.createTreeWalker(strip(), NodeFilter.SHOW_TEXT);
  const out = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.textContent);
  return norm(out.join(" "));
};
const isSelected = (el) => ["aria-pressed", "aria-selected", "aria-current", "aria-checked"]
  .some((a) => ["true", "page", "date"].includes(el.getAttribute(a)));
// Which of the seven columns a calendar cell sits in.
const columnOf = (button) => {
  let el = button;
  while (el.parentElement && el.parentElement.children.length === 1) el = el.parentElement;
  return [...el.parentElement.children].indexOf(el) % 7;
};

// ── Tracker calendar (R37, R38) ─────────────────────────────────────────

describe("Tracker calendar: cells", () => {
  it("each day cell shows only its date, no amount (ADR 0014)", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    const cells = dayCells();
    expect(cells).toHaveLength(31);
    for (const cell of cells) expect(norm(cell.textContent), labelOf(cell)).toMatch(/^\d{1,2}$/);
    expect(norm(cellFor("2 Mar").textContent)).toBe("2");
  });

  it("each past day's accessible name carries its date and verdict", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    for (let d = 1; d <= 9; d++) {
      const label = labelOf(cellFor(`${d} Mar`));
      expect(label).toMatch(new RegExp(`^${d} Mar\\b`));
      expect(label).toMatch(/(within|over) budget/);
    }
    expect(labelOf(cellFor("2 Mar"))).toMatch(/over budget/);
    expect(labelOf(cellFor("5 Mar"))).toMatch(/within budget/);
    expect(labelOf(cellFor("5 Mar"))).not.toMatch(/over budget/);
  });
});

describe("Tracker calendar: the selected-day strip", () => {
  it("tapping a day shows its amount, budget and entry count under the calendar", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("5 Mar");
    expect(stripText()).toContain("$4.50");
    expect(stripText()).toContain("$30.00");
    expect(stripText()).toMatch(/\b1 entr(y|ies)\b/);
  });

  it("tapping a day does not open the day sheet by itself (two taps, ADR 0014)", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("2 Mar");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("selecting another day moves the strip to it", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("5 Mar");
    await tapDay("2 Mar");
    expect(screen.getAllByTestId("day-strip")).toHaveLength(1);
    expect(stripText()).toContain("$39.80");
    expect(stripText()).toMatch(/\b2 entries\b/);
    expect(stripText()).not.toContain("$4.50");
  });

  // GUESS: the docs say a tapped day is "selected" but not how a screen reader hears it.
  it("the selected cell says it is selected, and only that one", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("5 Mar");
    await tapDay("2 Mar");
    expect(isSelected(cellFor("2 Mar"))).toBe(true);
    expect(isSelected(cellFor("5 Mar"))).toBe(false);
    expect(dayCells().filter(isSelected)).toHaveLength(1);
  });

  it("the strip opens that day's sheet", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("2 Mar");
    fireEvent.click(strip());
    await settle(400);
    const sheet = screen.getByRole("dialog");
    expect(sheet).toHaveTextContent("Lunch");
    expect(sheet).toHaveTextContent("Kopi");
    expect(sheet).not.toHaveTextContent("Bus");
  });

  it("a $0 day reads $0.00 against its budget, with no entries", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("3 Mar");
    expect(stripText()).toContain("$0.00");
    expect(stripText()).toContain("$30.00");
    expect(stripText()).toMatch(/\b(no|0) entries\b/i);
  });

  it("an overspent day shows what was spent and the budget, with no minus sign", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("2 Mar");
    expect(stripText()).toContain("$39.80");
    expect(stripText()).toContain("$30.00");
    expect(stripText()).not.toMatch(/[-−]\s*\$|\$\s*[-−]/);
  });

  // GUESS: the docs list the overspent day but not its words; it should say it went over.
  it("an overspent day says it went over", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("2 Mar");
    expect(stripText()).toMatch(/over/i);
  });

  // GUESS: a day before the budget started has no budget; the strip should not invent a $0.00 one.
  it("a day with no budget shows its spending and entries but no budget figure", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger, { budgetFrom: 4 }));
    await tapDay("2 Mar");
    expect(stripText()).toContain("$39.80");
    expect(stripText()).toMatch(/\b2 entries\b/);
    expect(stripText()).not.toContain("$0.00");
    expect(stripText()).not.toContain("$30.00");
    expect(labelOf(cellFor("2 Mar"))).not.toMatch(/over budget/);
  });

  it("a huge amount is printed whole in the strip, and not in the cell", async () => {
    const ledger = [...marchLedger, entry("h1", "2026-03-06", "expense", 123456789.5, "Car")];
    await open("/tracker", MAR10, monthOf(MAR10, ledger));
    await tapDay("6 Mar");
    expect(stripText()).toContain("$123,456,789.50");
    expect(norm(cellFor("6 Mar").textContent)).toBe("6");
    expect(stripText()).not.toMatch(/e\+|…/);
  });

  // GUESS: the docs say "entry count"; one entry is singular, as "1 restore left" is (R16).
  it("one entry reads '1 entry', not '1 entries'", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    await tapDay("5 Mar");
    expect(stripText()).toMatch(/\b1 entry\b/);
    expect(stripText()).not.toMatch(/\b1 entries\b/);
  });
});

describe("Tracker calendar: dates", () => {
  it("the first and last day of the month can each be selected", async () => {
    const today = "2026-03-31";
    await open("/tracker", today, monthOf(today, [
      entry("i1", "2026-03-01", "income", 900, "Allowance"),
      entry("t1", "2026-03-01", "expense", 7, "Toast"),
      entry("d1", "2026-03-31", "expense", 12, "Dinner"),
    ]));
    expect(dayCells()).toHaveLength(31);
    await tapDay("1 Mar");
    expect(stripText()).toContain("$7.00");
    await tapDay("31 Mar");
    expect(stripText()).toContain("$12.00");
    expect(stripText()).not.toContain("$7.00");
  });

  it("February has 28 days and its last one can be selected", async () => {
    const today = "2026-02-28";
    await open("/tracker", today, monthOf(today, [
      entry("i1", "2026-02-01", "income", 600, "Allowance"),
      entry("a1", "2026-02-01", "expense", 5, "Bread"),
      entry("z1", "2026-02-28", "expense", 12, "Dinner"),
    ]));
    expect(dayCells()).toHaveLength(28);
    expect(findCell("29 Feb")).toHaveLength(0);
    expect(findCell("1 Mar")).toHaveLength(0);
    await tapDay("1 Feb");
    expect(stripText()).toContain("$5.00");
    await tapDay("28 Feb");
    expect(stripText()).toContain("$12.00");
  });

  it("a leap February has 29 days", async () => {
    const today = "2028-02-29";
    await open("/tracker", today, monthOf(today, [
      entry("i1", "2028-02-01", "income", 600, "Allowance"),
      entry("a1", "2028-02-28", "expense", 6, "Bread"),
      entry("z1", "2028-02-29", "expense", 9, "Leap lunch"),
    ]));
    expect(dayCells()).toHaveLength(29);
    await tapDay("28 Feb");
    expect(stripText()).toContain("$6.00");
    await tapDay("29 Feb");
    expect(stripText()).toContain("$9.00");
  });

  // August 2026 starts on a Saturday and November 2026 on a Sunday, so one of
  // them starts in the last weekday column whichever day the week starts on.
  it("a month that starts in the last weekday column lines up and can be selected", async () => {
    const aug = "2026-08-31";
    await open("/tracker", aug, monthOf(aug, [entry("i1", "2026-08-01", "income", 900, "Allowance"), entry("a1", "2026-08-01", "expense", 7, "Toast")]));
    expect(dayCells()).toHaveLength(31);
    const augFirst = columnOf(cellFor("1 Aug"));
    expect(columnOf(cellFor("31 Aug"))).toBe((augFirst + 30) % 7);
    await tapDay("1 Aug");
    expect(stripText()).toContain("$7.00");
    cleanup();

    const nov = "2026-11-30";
    await open("/tracker", nov, monthOf(nov, [entry("i1", "2026-11-01", "income", 900, "Allowance"), entry("n1", "2026-11-01", "expense", 8, "Toast")]));
    expect(dayCells()).toHaveLength(30);
    const novFirst = columnOf(cellFor("1 Nov"));
    // Saturday then Sunday: one column on, wrapping round.
    expect(novFirst).toBe((augFirst + 1) % 7);
    await tapDay("1 Nov");
    expect(stripText()).toContain("$8.00");
  });
});

describe("Tracker calendar: states", () => {
  // GUESS: while the entries are loading, no day is claimed to have none.
  it("while the entries are loading, no day is said to have no entries or $0.00", async () => {
    await open("/tracker", MAR10, { ...monthOf(MAR10, marchLedger), overrides: { fetchTransactions: never } });
    expect(pageText()).not.toMatch(NONSENSE);
    const shown = screen.queryByTestId("day-strip");
    if (shown) expect(norm(shown.textContent)).not.toMatch(/\b(no|0) entries\b/i);
    const two = findCell("2 Mar")[0];
    if (two) expect(labelOf(two)).not.toMatch(/spent \$0\.00/);
  });

  // GUESS: a failed load says so rather than drawing an empty month.
  it("when the entries fail to load, it says so and claims no empty days", async () => {
    await open("/tracker", MAR10, { ...monthOf(MAR10, marchLedger), overrides: { fetchTransactions: refusal(500) } });
    expect(pageText()).not.toMatch(NONSENSE);
    expect(pageText()).toMatch(/Couldn.t/);
    const shown = screen.queryByTestId("day-strip");
    if (shown) expect(norm(shown.textContent)).not.toMatch(/\b(no|0) entries\b/i);
  });

  it("a month with no entries yet prints no amounts and no overspent days", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, febLedger));
    expect(pageText()).not.toMatch(NONSENSE);
    for (const cell of dayCells()) {
      expect(norm(cell.textContent), labelOf(cell)).toMatch(/^\d{1,2}$/);
      expect(labelOf(cell)).not.toMatch(/over budget/);
    }
  });
});

// ── Stats calendar (R37, R38) ───────────────────────────────────────────

const summary = (year, month, totalIncome, totalExpenses) => ({
  userId: "u1", year, month, totalIncome, totalExpenses, totalSaved: cents(totalIncome - totalExpenses),
  percentageSaved: totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 100) : 0,
  percentageSpent: totalIncome > 0 ? Math.round((totalExpenses / totalIncome) * 100) : 0,
});
const lifetime = { earned: 800, spent: 15, saved: 785, rate: 98, through: "2026-02-28" };
const statsOpts = (today, ledger, summaries) => ({ ...monthOf(today, ledger), overrides: { fetchAllSummaries: summaries, fetchLifetimeSavings: lifetime } });
// Oldest month first. Newest-first rows leave the Stats calendar holding only
// the current month; the docs don't say which order the API sends.
const marchStats = () => statsOpts(MAR10, [...febLedger, ...marchLedger], [summary(2026, 1, 800, 15), summary(2026, 2, 900, 44.3)]);

describe("Stats calendar", () => {
  it("its cells show only the date too (the card changed on both pages)", async () => {
    await open("/stats", MAR10, marchStats());
    expect(dayCells().length).toBeGreaterThan(0);
    for (const cell of dayCells()) expect(norm(cell.textContent), labelOf(cell)).toMatch(/^\d{1,2}$/);
    expect(labelOf(cellFor("2 Mar"))).toMatch(/^2 Mar\b/);
  });

  it("tapping a day shows its amount and entry count, and the strip opens the day sheet", async () => {
    await open("/stats", MAR10, marchStats());
    await tapDay("2 Mar");
    expect(stripText()).toContain("$39.80");
    expect(stripText()).toMatch(/\b2 entries\b/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(strip());
    await settle(400);
    expect(screen.getByRole("dialog")).toHaveTextContent("Lunch");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("Bus");
  });

  it("selecting another day on Stats moves the strip", async () => {
    await open("/stats", MAR10, marchStats());
    await tapDay("2 Mar");
    await tapDay("5 Mar");
    expect(screen.getAllByTestId("day-strip")).toHaveLength(1);
    expect(stripText()).toContain("$4.50");
    expect(stripText()).not.toContain("$39.80");
  });

  // ADR 0028: Stats' calendar has no budgets, so its strip shows amount and count only.
  it("on Stats the strip shows the day's amount and entries, but no budget", async () => {
    await open("/stats", MAR10, marchStats());
    await tapDay("5 Mar");
    expect(stripText()).toContain("$4.50");
    expect(stripText()).toContain("1 entry");
    expect(stripText()).not.toContain("$30.00");
  });

  it("the first and last day of an earlier month can be selected", async () => {
    const today = "2026-04-15";
    const ledger = [
      entry("i1", "2026-03-01", "income", 900, "Allowance"),
      entry("t1", "2026-03-01", "expense", 7, "Toast"),
      entry("d1", "2026-03-31", "expense", 12, "Dinner"),
      entry("g1", "2026-04-02", "expense", 3, "Gum"),
    ];
    await open("/stats", today, statsOpts(today, ledger, [summary(2026, 2, 900, 19), summary(2026, 3, 0, 3)]));
    if (findCell("1 Mar").length === 0) {
      fireEvent.click(screen.getByLabelText("Previous month"));
      await settle(300);
    }
    await tapDay("1 Mar");
    expect(stripText()).toContain("$7.00");
    await tapDay("31 Mar");
    expect(stripText()).toContain("$12.00");
  });

  it("a huge day on Stats is printed whole in the strip", async () => {
    const ledger = [...marchLedger, entry("h1", "2026-03-06", "expense", 123456789.5, "Car")];
    await open("/stats", MAR10, statsOpts(MAR10, ledger, [summary(2026, 2, 900, 123456833.8)]));
    await tapDay("6 Mar");
    expect(stripText()).toContain("$123,456,789.50");
    expect(norm(cellFor("6 Mar").textContent)).toBe("6");
  });
});

// ── This Period / History pills (R39) ───────────────────────────────────

const pill = (name) => screen.queryByRole("tab", { name }) ?? screen.getByRole("button", { name });

describe("This Period / History pills", () => {
  it("Tracker keeps both pills under their names", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    expect(pill("This Period")).toBeInTheDocument();
    expect(pill("History")).toBeInTheDocument();
  });

  // GUESS: the pill for the page you are on is the selected one.
  it("Tracker has This Period selected", async () => {
    await open("/tracker", MAR10, monthOf(MAR10, marchLedger));
    expect(isSelected(pill("This Period"))).toBe(true);
    expect(isSelected(pill("History"))).toBe(false);
  });

  // GUESS: History is the history page (Stats), as the pill's name says.
  it("History opens the history, where both pills are still there", async () => {
    await open("/tracker", MAR10, marchStats());
    fireEvent.click(pill("History"));
    await settle(600);
    expect(pageText()).toContain("Total Earned");
    expect(pill("This Period")).toBeInTheDocument();
    expect(isSelected(pill("History"))).toBe(true);
  });

  it("History is empty for a new user, with nothing broken on it", async () => {
    await open("/stats", MAR10, { ...monthOf(MAR10, []), overrides: { fetchAllSummaries: [], fetchLifetimeSavings: { earned: 0, spent: 0, saved: 0, rate: 0, through: null } } });
    expect(pageText()).not.toMatch(NONSENSE);
    expect(dayCells()).toHaveLength(0);
    expect(screen.queryByTestId("day-strip")).not.toBeInTheDocument();
  });

  // GUESS: an empty history is an empty state, not $0.00 tiles dressed as a record.
  it("a new user's History shows no $0.00 all-time tiles", async () => {
    await open("/stats", MAR10, { ...monthOf(MAR10, []), overrides: { fetchAllSummaries: [], fetchLifetimeSavings: { earned: 0, spent: 0, saved: 0, rate: 0, through: null } } });
    expect(pageText()).not.toMatch(/\$0\.00\s*Total (Earned|Spent|Saved)/);
  });
});

// ── Friends (R40) ───────────────────────────────────────────────────────

const ME_ROW = { id: "u1", username: "shaunteo", profilePicture: "", avatar: "", isMe: true, percentageSaved: 42, totalSaved: 420 };
const ZED_ROW = { id: "u2", username: "zed", profilePicture: "", avatar: "panda", isMe: false, percentageSaved: 50, totalSaved: 500 };
const ZED = { id: "u2", username: "zed", profilePicture: "", avatar: "panda" };
const myLifetime = { earned: 1000, spent: 580, saved: 420, rate: 42, through: "2026-02-28" };
const friendsOpts = (overrides = {}, me = {}) => ({
  ...monthOf(MAR10, marchLedger), me,
  overrides: { fetchFriends: [], fetchComparison: { through: "2026-02-28", leaderboard: [ME_ROW] }, fetchLifetimeSavings: myLifetime, ...overrides },
});
const RATE_LABEL = "Your Savings Rate So Far";
const NUDGE = "Add a friend to see how it compares.";
const searchField = () => screen.getByLabelText("Search users by username");

describe("Friends with no friends", () => {
  it("shows a card with your own rate, its label and the nudge", async () => {
    await open("/friends", MAR10, friendsOpts());
    expect(screen.getByText(RATE_LABEL)).toBeInTheDocument();
    expect(screen.getByText(NUDGE)).toBeInTheDocument();
    expect(pageText()).toContain("42%");
    expect(screen.getByRole("button", { name: "Find a Friend" })).toBeInTheDocument();
    expect(pageText()).not.toMatch(/Find someone/i);
    expect(pageText()).not.toMatch(/Your savings rate so far/);
  });

  it("Find a Friend puts you in the search field", async () => {
    await open("/friends", MAR10, friendsOpts());
    fireEvent.click(screen.getByRole("button", { name: "Find a Friend" }));
    await waitFor(() => expect(searchField()).toHaveFocus());
  });

  it("a brand-new user with no rate yet still gets the card, at 0%", async () => {
    await open("/friends", MAR10, friendsOpts({
      fetchComparison: { through: null, leaderboard: [{ ...ME_ROW, percentageSaved: 0, totalSaved: 0 }] },
      fetchLifetimeSavings: { earned: 0, spent: 0, saved: 0, rate: 0, through: null },
    }));
    expect(screen.getByText(RATE_LABEL)).toBeInTheDocument();
    expect(pageText()).toContain("0%");
    expect(screen.getByRole("button", { name: "Find a Friend" })).toBeInTheDocument();
    expect(pageText()).not.toMatch(NONSENSE);
  });

  // Not tested: an empty board. README: GET /api/friends/comparison is the
  // "All-time savings leaderboard (you + friends)", so it always has your row.
});

describe("Friends with one friend", () => {
  it("shows the leaderboard and no card", async () => {
    await open("/friends", MAR10, friendsOpts({ fetchFriends: [ZED], fetchComparison: { through: "2026-02-28", leaderboard: [ZED_ROW, ME_ROW] } }));
    expect(pageText()).toMatch(/1\s*zed\s*50%/);
    expect(pageText()).toMatch(/2\s*S?shaunteo\s*You\s*42%/);
    expect(screen.queryByRole("button", { name: "Find a Friend" })).not.toBeInTheDocument();
    expect(screen.queryByText(NUDGE)).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/your savings rate so far/i);
  });
});

describe("Friends before there is a board", () => {
  // GUESS: while loading, the page doesn't yet claim you have no friends.
  it("while loading, says nothing about having no friends", async () => {
    await open("/friends", MAR10, friendsOpts({ fetchFriends: never, fetchComparison: never }));
    expect(screen.queryByText(NUDGE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Find a Friend" })).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(NONSENSE);
  });

  // GUESS: a failed request is not "you have no friends".
  it("when the request fails, it does not claim you have no friends", async () => {
    await open("/friends", MAR10, friendsOpts({ fetchFriends: refusal(500), fetchComparison: refusal(500) }));
    expect(screen.queryByText(NUDGE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Find a Friend" })).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(NONSENSE);
  });

  // GUESS: the catalog's "request failed" state offers a retry, as the other pages' failed states do.
  it.fails("when the request fails, it offers Try Again", async () => {
    await open("/friends", MAR10, friendsOpts({ fetchFriends: refusal(500), fetchComparison: refusal(500) }));
    expect(screen.getByRole("button", { name: "Try Again" })).toBeInTheDocument();
  });

  it("a demo account gets no card and no board (ADR 0006)", async () => {
    const server = await open("/friends", MAR10, friendsOpts({}, { isDemo: true }));
    expect(screen.queryByText(RATE_LABEL)).not.toBeInTheDocument();
    expect(screen.queryByText(NUDGE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Find a Friend" })).not.toBeInTheDocument();
    expect(server.api.fetchComparison).not.toHaveBeenCalled();
  });

  // GUESS: the API refuses every friends call for a demo, so the app makes none.
  it("a demo account asks the API for no friends data at all", async () => {
    const server = await open("/friends", MAR10, friendsOpts({}, { isDemo: true }));
    expect(server.api.fetchFriends).not.toHaveBeenCalled();
    expect(server.api.fetchRequests).not.toHaveBeenCalled();
    expect(server.api.searchUsers).not.toHaveBeenCalled();
  });
});

// ── Plan (R41) ──────────────────────────────────────────────────────────

const PLAN_TITLES = ["What If I Buy…", "Pace & Forecast", "Savings Goal or Daily Cap", "Dynamic Daily Budget"];

describe("Plan titles", () => {
  it("shows the four card titles in Title Case, exactly", async () => {
    await open("/plan", MAR10, monthOf(MAR10, marchLedger));
    for (const title of PLAN_TITLES) expect(screen.getByText(title), title).toBeInTheDocument();
  });

  it("the old titles are gone", async () => {
    await open("/plan", MAR10, monthOf(MAR10, marchLedger));
    const text = pageText();
    expect(text).not.toContain("What if I buy");
    expect(text).not.toContain("Pace & forecast");
    expect(text).not.toContain("Dynamic daily budget");
    expect(text).not.toMatch(/Goal ↔ daily cap/i);
  });

  it("past the budget, the hero still reads 'Past this month's budget'", async () => {
    const opts = monthOf(MAR10, [entry("i1", "2026-03-01", "income", 900, "Allowance"), entry("r1", "2026-03-02", "expense", 950, "Rent")]);
    opts.streak = { ...opts.streak, overspentBy: 50, today: { spent: 0, budget: 0, remaining: 0, within: true } };
    await open("/plan", MAR10, opts);
    expect(pageText()).toContain("Past this month's budget");
    expect(pageText()).not.toMatch(NONSENSE);
  });

  it("on the last day, the hero still reads 'Left for the rest of today'", async () => {
    const today = "2026-03-31";
    await open("/plan", today, monthOf(today, marchLedger));
    expect(pageText()).toContain("Left for the rest of today");
    expect(pageText()).not.toMatch(/NaN|Infinity|÷ 0 days/);
  });
});

// ── Budget Period sheet (R42–R45) ───────────────────────────────────────

const MONTH_LINE = "Runs from the 1st to the end of each month.";
const DAYS_LINE = "Runs for as many days as you pick, like a fortnight.";
const TERM_LINE = "One lump sum, spread over several months.";
const WARNING = "Your streak is re-scored. Entries stay, and switching back undoes it.";
const TERM_PANEL = "Log the money as income. Each month gets a share, and overspending shrinks the rest.";
const MODE_LINES = [MONTH_LINE, DAYS_LINE, TERM_LINE];

const sheet = () => screen.getByRole("dialog");
const sheetText = () => norm(sheet().textContent);
const inSheet = (name) => within(sheet()).queryByRole("tab", { name }) ?? within(sheet()).getByRole("button", { name });
// A sentence may carry a bold part; it is still one sentence to the reader.
const sentences = (text) => within(sheet()).queryAllByText((_, el) => norm(el.textContent) === text);
const hasSentence = (text) => sentences(text).length > 0;
// Every piece of text in an element, in order.
const textsOf = (root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (norm(n.textContent)) out.push(norm(n.textContent));
  return out;
};
const tap = async (el, quiet = 400) => { fireEvent.click(el); await settle(quiet); };

const NOV_PERIOD = { id: "p1", start: "2026-11-01", end: "2026-11-14", days: 14, savings: 0, savesTotal: 1, daysLeft: 5, funding: null, cycle: null, cycles: null };
const DEC_PERIOD = { id: "p2", start: "2026-12-01", end: "2026-12-14", days: 14, savings: 0, savesTotal: 1, daysLeft: 14, funding: null, cycle: null, cycles: null };
const TERM_ROW = { id: "t1", start: "2026-10-01", end: "2027-01-31", months: 4, income: 2000, spent: 300, saved: 0, left: 1700 };
const cycle = (daysLeft) => ({ id: "t1:2", start: "2026-11-01", end: "2026-11-30", days: 30, savings: 0, savesTotal: 3, daysLeft, funding: 500, cycle: 2, cycles: 4 });
const novLedger = [entry("n1", "2026-10-01", "income", 2000, "Allowance"), entry("n2", "2026-11-03", "expense", 12, "Lunch")];

// Each state the sheet can open in: [name, today, server options].
const STATES = {
  month: ["2026-11-10", { ...monthOf("2026-11-10", novLedger) }],
  daysRunning: ["2026-12-01", { mode: "days", period: DEC_PERIOD, ledger: novLedger }],
  daysNone: ["2026-11-10", { mode: "days", period: null, status: "none", ledger: [] }],
  daysLapsed: ["2026-12-01", { mode: "days", period: null, status: "lapsed", previous: { ...NOV_PERIOD, daysLeft: 0 }, ledger: novLedger }],
  termNone: ["2026-11-10", { mode: "term", period: null, status: "none", ledger: [] }],
  termRunning: ["2026-11-20", { mode: "term", period: cycle(11), term: TERM_ROW, ledger: novLedger }],
};

async function periodSheet(state, extra = {}, tweak) {
  const [today, options] = STATES[state];
  const server = await open("/more", today, { ...options, ...extra }, { tweak });
  await tap(screen.getByRole("button", { name: /^Budget Period/ }));
  return server;
}

describe("Budget Period sheet: one line for the mode you're in (R42, ADR 0017)", () => {
  it("Month says when it runs", async () => {
    await periodSheet("month");
    expect(hasSentence(MONTH_LINE)).toBe(true);
    expect(hasSentence(DAYS_LINE)).toBe(false);
    expect(hasSentence(TERM_LINE)).toBe(false);
  });

  it.each(["daysRunning", "daysNone", "daysLapsed"])("Days (%s) says when it runs", async (state) => {
    await periodSheet(state);
    expect(hasSentence(DAYS_LINE)).toBe(true);
    expect(hasSentence(MONTH_LINE)).toBe(false);
  });

  it("Allowance shows only its panel line, not its mode line", async () => {
    await periodSheet("termNone");
    expect(hasSentence(TERM_PANEL)).toBe(true);
    expect(hasSentence(TERM_LINE)).toBe(false);
    expect(hasSentence(MONTH_LINE)).toBe(false);
  });

  it("a running allowance doesn't show the mode line either", async () => {
    await periodSheet("termRunning");
    expect(hasSentence(TERM_LINE)).toBe(false);
  });

  it.each(Object.keys(STATES))("%s: no always-on re-score line", async (state) => {
    await periodSheet(state);
    expect(sheetText()).not.toMatch(/re-score/i);
    expect(sheetText()).not.toMatch(/Changing this/i);
  });
});

describe("Budget Period sheet: the confirm step (R43)", () => {
  it.each([
    ["month", "Days", DAYS_LINE],
    ["month", "Allowance", TERM_LINE],
    ["daysNone", "Month", MONTH_LINE],
    ["daysRunning", "Allowance", TERM_LINE],
    ["termNone", "Days", DAYS_LINE],
    ["termNone", "Month", MONTH_LINE],
  ])("from %s, tapping %s shows that mode's line, then the warning, over Cancel / Switch", async (state, tabName, line) => {
    const server = await periodSheet(state);
    await tap(inSheet(tabName));
    expect(hasSentence(line)).toBe(true);
    expect(sentences(WARNING)).not.toHaveLength(0);
    expect(within(sheet()).getAllByText((_, el) => el.children.length === 0 && norm(el.textContent) === WARNING).length).toBeLessThanOrEqual(1);
    const lineEl = sentences(line).at(-1);
    const warnEl = sentences(WARNING).at(-1);
    const cancel = within(sheet()).getByRole("button", { name: "Cancel" });
    const switcher = within(sheet()).getByRole("button", { name: "Switch" });
    expect(lineEl.compareDocumentPosition(warnEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(warnEl.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(warnEl.compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(server.api.setPeriodMode).not.toHaveBeenCalled();
  });

  it.each([
    ["month", "Days"],
    ["month", "Allowance"],
    ["daysRunning", "Month"],
    ["termNone", "Days"],
  ])("from %s, tapping %s changes nothing else in the panel until Switch", async (state, tabName) => {
    const server = await periodSheet(state);
    const before = textsOf(sheet()).filter((t) => !MODE_LINES.includes(t));
    await tap(inSheet(tabName));
    expect(textsOf(sheet())).toEqual(expect.arrayContaining(before));
    expect(server.api.setPeriodMode).not.toHaveBeenCalled();
    expect(server.api.startPeriod).not.toHaveBeenCalled();
    expect(server.api.startTerm).not.toHaveBeenCalled();
  });

  it("Allowance's panel line doesn't appear before Switch", async () => {
    await periodSheet("month");
    await tap(inSheet("Allowance"));
    expect(hasSentence(TERM_PANEL)).toBe(false);
  });

  it.each([
    ["month", "Days"],
    ["daysRunning", "Allowance"],
    ["termNone", "Month"],
  ])("from %s, Cancel after tapping %s leaves everything as it was", async (state, tabName) => {
    const server = await periodSheet(state);
    const before = textsOf(sheet());
    await tap(inSheet(tabName));
    await tap(within(sheet()).getByRole("button", { name: "Cancel" }));
    expect(textsOf(sheet())).toEqual(before);
    expect(within(sheet()).queryByRole("button", { name: "Switch" })).not.toBeInTheDocument();
    expect(sheetText()).not.toMatch(/re-score/i);
    expect(server.api.setPeriodMode).not.toHaveBeenCalled();
  });

  // ADR 0027: while a switch is proposed, the tapped mode's tab is the highlighted one.
  it("while a switch is proposed, the tapped mode's tab is highlighted", async () => {
    await periodSheet("month");
    expect(isSelected(inSheet("Month"))).toBe(true);
    await tap(inSheet("Days"));
    expect(isSelected(inSheet("Days"))).toBe(true);
    expect(isSelected(inSheet("Month"))).toBe(false);
    expect(sheetText()).toMatch(/re-scored/i);
  });

  // GUESS: tapping the mode you're already in proposes nothing.
  it("tapping the mode you're already in asks nothing", async () => {
    const server = await periodSheet("month");
    await tap(inSheet("Month"));
    expect(sheetText()).not.toMatch(/re-score/i);
    expect(within(sheet()).queryByRole("button", { name: "Switch" })).not.toBeInTheDocument();
    expect(server.api.setPeriodMode).not.toHaveBeenCalled();
  });

  it("Switch makes the change once, and the sheet then speaks for the new mode", async () => {
    let mode = "month";
    const month = STATES.month[1].period;
    const body = () => ({ mode, status: mode === "month" ? "active" : "none", current: mode === "month" ? month : null, previous: null, history: [], term: null, terms: [] });
    const server = await periodSheet("month", {
      overrides: {
        fetchPeriod: async () => body(),
        setPeriodMode: async (m) => { mode = typeof m === "string" ? m : (m?.mode ?? mode); return body(); },
      },
    }, (s) => {
      const me = s.api.fetchMe.getMockImplementation();
      s.api.fetchMe = vi.fn(async () => ({ ...(await me()), budgetMode: mode }));
    });
    await tap(inSheet("Days"));
    await tap(within(sheet()).getByRole("button", { name: "Switch" }), 700);
    expect(server.api.setPeriodMode).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(server.api.setPeriodMode.mock.calls[0])).toContain("days");
    if (!screen.queryByRole("dialog")) await tap(screen.getByRole("button", { name: /^Budget Period/ }));
    expect(hasSentence(DAYS_LINE)).toBe(true);
    expect(hasSentence(MONTH_LINE)).toBe(false);
    expect(sheetText()).not.toMatch(/re-score/i);
  });
});

describe("Budget Period sheet: panel copy (R44, R45)", () => {
  it("a running days period says when it ends, and no more", async () => {
    await periodSheet("daysRunning");
    expect(hasSentence("Runs to 14 Dec 2026.")).toBe(true);
    expect(sheetText()).not.toMatch(/recalculated/i);
  });

  it("a lapsed days period says it has ended", async () => {
    await periodSheet("daysLapsed");
    expect(hasSentence("Your last period, 1 – 14 Nov, has ended. Start another to keep tracking.")).toBe(true);
  });

  it("Remove This Period asks first, briefly", async () => {
    const server = await open("/more", "2026-11-10", { mode: "days", period: NOV_PERIOD, ledger: novLedger });
    await tap(screen.getByRole("button", { name: /^Budget Period/ }));
    await tap(within(sheet()).getByRole("button", { name: "Remove This Period" }));
    expect(hasSentence("Remove 1 – 14 Nov? Its days leave your streak. Transactions are kept.")).toBe(true);
    expect(server.api.deletePeriod).not.toHaveBeenCalled();
  });

  it("the Allowance panel keeps its date helper and 'Runs to … Resets on the 1st.'", async () => {
    await periodSheet("termNone");
    expect(hasSentence(TERM_PANEL)).toBe(true);
    expect(sheetText()).toContain("The day the money arrived.");
    const sixMonths = within(sheet()).queryByRole("button", { name: "6 months" });
    if (sixMonths) await tap(sixMonths);
    expect(sheetText()).toMatch(/Runs to [^.]+\. Resets on the 1st\./);
  });

  it.each([
    [1, "1 day left"],
    [2, "2 days left"],
  ])("a running allowance with %i to go says '%s'", async (daysLeft, words) => {
    const today = daysLeft === 1 ? "2026-11-30" : "2026-11-29";
    await open("/more", today, { mode: "term", period: cycle(daysLeft), term: TERM_ROW, ledger: novLedger });
    await tap(screen.getByRole("button", { name: /^Budget Period/ }));
    expect(sheetText()).toContain(words);
    expect(sheetText()).not.toMatch(/\b1 days left\b/);
  });

  it("a days period on its last day never says '1 days left'", async () => {
    await open("/more", "2026-11-14", { mode: "days", period: { ...NOV_PERIOD, daysLeft: 1 }, ledger: novLedger });
    await tap(screen.getByRole("button", { name: /^Budget Period/ }));
    expect(sheetText()).not.toMatch(/\b1 days left\b/);
    expect(pageText()).not.toMatch(/\b1 days left\b/);
  });

  it.each(["daysNone", "termNone"])("%s: with no period yet, nothing to remove and nothing ended", async (state) => {
    await periodSheet(state);
    expect(within(sheet()).queryByRole("button", { name: /^Remove This/ })).not.toBeInTheDocument();
    expect(sheetText()).not.toMatch(/has ended/);
    expect(sheetText()).not.toMatch(NONSENSE);
  });
});

// ── More (R46) ──────────────────────────────────────────────────────────

describe("More page", () => {
  it("its rows keep their names", async () => {
    await open("/more", MAR10, monthOf(MAR10, marchLedger));
    for (const name of [/^Budget Period/, /^Savings Target/, /^Bank Accounts/, /^Categories/, /^Repeating Entries/, /^Tours & Tips/, /Friends/]) {
      expect(screen.getByRole("button", { name }), String(name)).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Log Out" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Account" })).toBeInTheDocument();
  });

  it("Delete Account asks first, then deletes once and signs you out", async () => {
    const server = await open("/more", MAR10, monthOf(MAR10, marchLedger));
    await tap(screen.getByRole("button", { name: "Delete Account" }));
    expect(server.api.deleteAccount).not.toHaveBeenCalled();
    fireEvent.click(within(sheet()).getByRole("button", { name: "Delete Account" }));
    await waitFor(() => expect(server.api.deleteAccount).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Continue with Google" }, { timeout: 6000 })).toBeInTheDocument();
    expect(localStorage.getItem("bnm_token")).toBeNull();
  });

  // GUESS: the confirm's way out is named Cancel, like the Budget Period sheet's.
  it("Delete Account's Cancel deletes nothing", async () => {
    const server = await open("/more", MAR10, monthOf(MAR10, marchLedger));
    await tap(screen.getByRole("button", { name: "Delete Account" }));
    await tap(within(sheet()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(server.api.deleteAccount).not.toHaveBeenCalled();
    expect(localStorage.getItem("bnm_token")).not.toBeNull();
  });

  it("a double-tapped Delete Account is sent once", async () => {
    const server = await open("/more", MAR10, { ...monthOf(MAR10, marchLedger), overrides: { deleteAccount: never } });
    await tap(screen.getByRole("button", { name: "Delete Account" }));
    const confirm = within(sheet()).getByRole("button", { name: "Delete Account" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await settle(300);
    if (confirm.isConnected) fireEvent.click(confirm);
    await settle(300);
    expect(server.api.deleteAccount).toHaveBeenCalledTimes(1);
  });

  it("a failed delete keeps you signed in", async () => {
    await open("/more", MAR10, { ...monthOf(MAR10, marchLedger), overrides: { deleteAccount: refusal(500) } });
    await tap(screen.getByRole("button", { name: "Delete Account" }));
    await tap(within(sheet()).getByRole("button", { name: "Delete Account" }), 600);
    expect(localStorage.getItem("bnm_token")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Continue with Google" })).not.toBeInTheDocument();
  });
});

// ── Login (R47) ─────────────────────────────────────────────────────────

describe("Login", () => {
  it("offers Google sign-in (which also signs you up) and the demo, with no password to type", async () => {
    await open("/login", MAR10, monthOf(MAR10, []), { signedIn: false });
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try the Demo" })).toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it("a Google sign-in that didn't complete says so", async () => {
    window.history.replaceState(null, "", "/login?error=oauth");
    await open("/login?error=oauth", MAR10, monthOf(MAR10, []), { signedIn: false });
    expect((await screen.findAllByText("Google sign-in could not be completed. Please try again.")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
  });

  it("a rate-limited demo leaves you signed out on the login page", async () => {
    const server = await open("/login", MAR10, { ...monthOf(MAR10, []), overrides: { demoLogin: refusal(429, "Too many requests, please try again later.") } }, { signedIn: false });
    await tap(screen.getByRole("button", { name: "Try the Demo" }), 600);
    expect(server.api.demoLogin).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(localStorage.getItem("bnm_token")).toBeNull();
  });

  // GUESS: the rate-limited state says why, in words, and lets you try again later.
  it("a rate-limited demo says why and can be tried again", async () => {
    await open("/login", MAR10, { ...monthOf(MAR10, []), overrides: { demoLogin: refusal(429, "Too many requests, please try again later.") } }, { signedIn: false });
    await tap(screen.getByRole("button", { name: "Try the Demo" }), 600);
    expect(pageText()).toMatch(/too many|try again|busy/i);
    expect(screen.getByRole("button", { name: "Try the Demo" })).toBeEnabled();
  });

  // GUESS: a demo that fails for another reason says so too, and the button comes back.
  it("a failed demo says so and the button comes back", async () => {
    await open("/login", MAR10, { ...monthOf(MAR10, []), overrides: { demoLogin: refusal(500, "Something broke") } }, { signedIn: false });
    await tap(screen.getByRole("button", { name: "Try the Demo" }), 600);
    expect(pageText()).toMatch(/couldn.t|try again|went wrong/i);
    expect(screen.getByRole("button", { name: "Try the Demo" })).toBeEnabled();
    expect(localStorage.getItem("bnm_token")).toBeNull();
  });
});

// ── Setup checklist (R47) ───────────────────────────────────────────────

const SETUP = ["Log the money coming in this month", "Set what you want to keep each month", "Log your first spend"];
const ticks = () => SETUP.map((label) => {
  expect(pageText(), label).toContain(label);
  return pageText().includes(`${label} — done`) ? 1 : 0;
}).join("");
function setupAccount({ income = false, savings = 0, spend = false, tours = [], toursOff = true } = {}) {
  const ledger = [...(income ? [entry("p", "2026-03-01", "income", 900, "Pay")] : []), ...(spend ? [entry("s", "2026-03-05", "expense", 35, "Lunch")] : [])];
  const earned = income ? 900 : 0;
  const spent = spend ? 35 : 0;
  return {
    mode: "month",
    period: { start: "2026-03-01", end: "2026-03-31", days: 31, savings, savesTotal: 3, daysLeft: 22, funding: null, cycle: null, cycles: null },
    ledger,
    home: { periodIncome: earned, periodExpenses: spent, periodSavings: savings, leftToSpend: earned - spent - savings },
    streak: { hasIncome: income, periodSavings: savings, leftToSpend: earned - spent - savings },
    me: { tours, toursOff, savingsByMonth: savings ? { "2026-03": savings } : {} },
    overrides: { markTours: async (ids) => ({ tours: [...tours, ...(Array.isArray(ids) ? ids : [])] }) },
  };
}

describe("Setup checklist", () => {
  it("a brand-new user sees three steps with nothing done", async () => {
    await open("/", MAR10, setupAccount());
    expect(pageText()).toContain("Set Up in Three Steps");
    expect(ticks()).toBe("000");
  });

  it("part done ticks only what is done", async () => {
    await open("/", MAR10, setupAccount({ income: true, tours: ["setup.begun"] }));
    expect(pageText()).toContain("Set Up in Three Steps");
    expect(ticks()).toBe("100");
  });

  it("with only the last step done, only that one is ticked", async () => {
    await open("/", MAR10, setupAccount({ spend: true, tours: ["setup.begun"] }));
    expect(ticks()).toBe("001");
  });

  it("once the last step is done, it says you're all set", async () => {
    const restore = fakeLayout();
    try {
      await open("/", MAR10, setupAccount({ income: true, spend: true, savings: 100, tours: ["setup.begun"], toursOff: false }));
      expect(pageText()).toContain("You're All Set");
    } finally {
      restore();
    }
  });
});
