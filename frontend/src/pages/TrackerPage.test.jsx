// The tracker's numerator. This page computes its own totals from the window's
// transactions, which is right until the window's money didn't arrive in it —
// a term cycle spends a slice of a lump sum banked months earlier. Reading
// logged income there put "Unspent $2,090.50" on this page directly under a
// home screen reading "$1,162.75 left", for the same September.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-09-06",
}));

const fetchTransactions = vi.fn();
const fetchStreak = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchTransactions: (...a) => fetchTransactions(...a),
  fetchStreak: (...a) => fetchStreak(...a),
  setMonthlySavings: vi.fn(),
  updatePeriod: vi.fn(),
  updateTerm: vi.fn(),
}));

// The add sheet opens in place now (ADR 0045 item 3): the page asks the app's
// sheet host rather than navigating to Transactions.
const openAdd = vi.fn();
vi.mock("@/hooks/useAddEntry", async (importOriginal) => ({
  ...(await importOriginal()),
  useAddEntry: () => ({ openAdd, openEdit: vi.fn() }),
}));
afterEach(() => openAdd.mockClear());
const navigate = vi.fn();
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => navigate,
}));

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { savingsByMonth: {} }, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useCategories", () => ({
  useCategories: () => ({ getCategory: () => ({ color: "#666", icon: () => null }) }),
}));
vi.mock("@/hooks/useTheme", () => ({ useTheme: () => ({ isDark: false }) }));
vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value) => value }));
vi.mock("@/hooks/useChartColors", () => ({
  useChartColors: () => ({
    grid: "#eee", axis: "#888", cursor: "#eee", primary: "#0a0", spent: "#666",
    saved: "#0a0", over: "#c00", neutral: "#999",
    tooltipBg: "#fff", tooltipBorder: "#ddd", tooltipText: "#000",
  }),
}));

let mockPeriod;
vi.mock("@/hooks/useBudgetPeriod", () => ({
  useBudgetPeriod: () => mockPeriod,
}));

import TrackerPage from "@/pages/TrackerPage";

// September, month three of a six-month allowance: $1,272.25 of the lump sum
// is this month's, and $109.50 of it has gone.
const termPeriod = () => ({
  loading: false,
  mode: "term",
  noun: "month",
  status: "active",
  current: {
    id: "t:2",
    start: "2026-09-01",
    end: "2026-09-30",
    days: 30,
    daysLeft: 25,
    savings: 0,
    funding: 1272.25,
    cycle: 3,
    cycles: 6,
  },
  term: {
    id: "t",
    start: "2026-07-01",
    end: "2026-12-31",
    months: 6,
    income: 6985.33,
    spent: 2005.84,
    left: 4979.49,
  },
  history: [
    { start: "2026-07-01", end: "2026-07-31", funding: 797.56 },
    { start: "2026-08-01", end: "2026-08-31", funding: 852.68 },
    { start: "2026-09-01", end: "2026-09-30", funding: 1272.25 },
    { start: "2026-10-01", end: "2026-10-31", funding: null },
    { start: "2026-11-01", end: "2026-11-30", funding: null },
    { start: "2026-12-01", end: "2026-12-31", funding: null },
  ],
  refresh: vi.fn(),
});

const monthPeriod = () => ({
  loading: false,
  mode: "month",
  noun: "month",
  status: "active",
  current: { id: "m", start: "2026-09-01", end: "2026-09-30", days: 30, daysLeft: 25, savings: 0 },
  term: null,
  history: [],
  refresh: vi.fn(),
});

// The only income row inside September is a $2,200 top-up. Reading it as the
// month's budget is exactly the bug.
const txns = [
  { _id: "i1", date: "2026-09-05T00:00:00.000Z", type: "income", amount: 2200, category: "Allowance", description: "Allowance" },
  { _id: "e1", date: "2026-09-01T00:00:00.000Z", type: "expense", amount: 109.5, category: "F & B", description: "Groceries" },
];

const show = async () => {
  render(
    <MemoryRouter>
      <TrackerPage />
    </MemoryRouter>
  );
  await screen.findByText(/Tracker/);
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchTransactions.mockResolvedValue(txns);
  fetchStreak.mockResolvedValue({ periodDays: [], today: { budget: 46.51 } });
  mockPeriod = termPeriod();
});

describe("doors out of the period detail", () => {
  it("switches to History through the spending toggle", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await show();
    // The toggle is what unified this page with the old Stats screen.
    await user.click(screen.getByRole("tab", { name: "History" }));
    expect(navigate).toHaveBeenCalledWith("/stats");
  });

  it("sends the reader to the leaderboard, scored on this same period", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await show();
    // Friends had no entry point outside the More tab before this.
    await user.click(await screen.findByRole("button", { name: /Friends/ }));
    expect(navigate).toHaveBeenCalledWith("/friends");
  });

  it("frames the page as this window, day by day", async () => {
    await show();
    expect(await screen.findByText(/day by day/)).toBeInTheDocument();
  });
});

describe("a month with a savings target set", () => {
  // The state the ring never covered: every other fixture here has savings: 0.
  // September gets $2,200 in, $109.50 out, and $500 reserved before any of it
  // can be spent — so what is actually left to spend is $1,590.50, and the
  // spendable base is $1,700, not $2,200.
  const withTarget = () => ({
    ...monthPeriod(),
    current: { ...monthPeriod().current, savings: 500 },
  });

  it("counts the reserve as its own slice, so the parts still sum to income", async () => {
    mockPeriod = withTarget();
    await show();
    // Reserved is money you have but may not spend. Folding it into "unspent"
    // is what let the ring read 95% directly above "Goal: set aside $500".
    expect(await screen.findByText("Reserved")).toBeInTheDocument();
    expect(screen.getByText("Left to Spend")).toBeInTheDocument();
    expect(screen.getAllByText("$500.00").length).toBeGreaterThan(0);
    expect(screen.getByText("$1,590.50")).toBeInTheDocument();
    // Spent + Reserved + Left to Spend = Income, printed under the rule.
    expect(screen.getAllByText("$2,200.00").length).toBeGreaterThan(0);
  });

  it("prints the same fraction Home does, off the spendable budget", async () => {
    mockPeriod = withTarget();
    await show();
    // $109.50 of a $1,700 spendable budget is 6% spent -> 94% left. Dividing by
    // the full $2,200 gives 95%, which is the figure that disagreed with Home.
    const ring = await screen.findByText("94%");
    expect(ring).toBeInTheDocument();
    expect(ring.closest("div").textContent).toMatch(/Left/);
    // The breakdown tiles at the foot may still divide by income — they say so
    // in their own caption ("% of income"), which is what the ring never did.
    const byIncome = screen.queryByText("95%");
    if (byIncome) {
      expect(byIncome.closest("div").textContent).toMatch(/of income/i);
    }
  });
});

// ADR 0038: past what was available to spend, the ring names the dollars over
// instead of a percentage ("-4,900% UNSPENT" told nobody anything).
describe("the ring when spending passes what was available", () => {
  const ledger = (income, spent) => [
    ...(income > 0
      ? [{ _id: "i", date: "2026-09-02T00:00:00.000Z", type: "income", amount: income, category: "Allowance", description: "In" }]
      : []),
    ...(spent > 0
      ? [{ _id: "e", date: "2026-09-03T00:00:00.000Z", type: "expense", amount: spent, category: "F & B", description: "Out" }]
      : []),
  ];
  const withTarget = (savings) => ({
    ...monthPeriod(),
    current: { ...monthPeriod().current, savings },
  });
  const ring = () => screen.getByTestId("tracker-ring");

  beforeEach(() => {
    mockPeriod = monthPeriod();
  });

  it.each([
    ["1% over", 1000, 1010, "$10.00"],
    ["100% over", 1000, 2000, "$1,000.00"],
    ["4,900% over", 100, 5000, "$4,900.00"],
    ["spending and no income", 0, 50, "$50.00"],
  ])("shows dollars over, not a percentage, at %s", async (_n, income, spent, over) => {
    fetchTransactions.mockResolvedValue(ledger(income, spent));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(within(ring()).getByText("Overspent")).toBeInTheDocument();
    expect(within(ring()).getByText(over)).toBeInTheDocument();
    expect(ring().textContent).not.toMatch(/%|Unspent|Left/i);
  });

  // At 200% text the ring and its legend side by side overran the card: the
  // labels shrank to a letter and "83% LEFT" spilled over the ring. The ring
  // now grows with the type it holds (104px at the normal size), and the
  // legend drops under it when it can't have its room.
  it("sizes the ring in em so it grows with the text, and lets the legend drop under it", async () => {
    fetchTransactions.mockResolvedValue(ledger(1000, 400));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(ring()).toHaveClass("w-[max(104px,6.5em)]", "h-[max(104px,6.5em)]");
    expect(ring().parentElement).toHaveClass("flex-wrap");
    expect(ring().nextElementSibling).toHaveClass("min-w-[7.5em]");
  });

  it("lets a legend amount break rather than leave the card", async () => {
    fetchTransactions.mockResolvedValue(ledger(1000, 400));
    await show();
    await screen.findByTestId("tracker-ring");
    const amount = screen.getAllByText(/^\$/).find((el) => el.tagName === "DD" || el.closest("dd"));
    expect(amount.closest("dd")).toHaveClass("break-words", "max-w-full");
  });

  it("never cuts a huge amount: it moves out of the ring to its own line", async () => {
    fetchTransactions.mockResolvedValue(ledger(0, 123456789.1));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(within(ring()).getByText("Overspent")).toBeInTheDocument();
    expect(within(ring()).queryByText("$123,456,789.10")).not.toBeInTheDocument();
    expect(screen.getByText("$123,456,789.10 over")).toBeInTheDocument();
  });

  it("keeps a percentage at exactly 0%, with no minus sign", async () => {
    fetchTransactions.mockResolvedValue(ledger(1000, 1000));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(within(ring()).getByText("0%")).toBeInTheDocument();
    expect(within(ring()).getByText("Unspent")).toBeInTheDocument();
    expect(ring().textContent).not.toMatch(/Overspent|-/);
  });

  it("calls a sub-cent overspend 0%, not -0%", async () => {
    fetchTransactions.mockResolvedValue(ledger(1000, 1000.004));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(ring().textContent).not.toMatch(/Overspent|-/);
  });

  it("counts a savings target as unavailable", async () => {
    mockPeriod = withTarget(500);
    // Spendable is 2,200 - 500 = 1,700; 1,800 spent is $100 over.
    fetchTransactions.mockResolvedValue(ledger(2200, 1800));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(within(ring()).getByText("Overspent")).toBeInTheDocument();
    expect(within(ring()).getByText("$100.00")).toBeInTheDocument();
  });

  it("with a target, spending the whole spendable amount reads 0% Left", async () => {
    mockPeriod = withTarget(500);
    fetchTransactions.mockResolvedValue(ledger(2200, 1700));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(within(ring()).getByText("0%")).toBeInTheDocument();
    expect(within(ring()).getByText("Left")).toBeInTheDocument();
  });

  it("with a target and no income, spending is all over", async () => {
    mockPeriod = withTarget(500);
    fetchTransactions.mockResolvedValue(ledger(0, 50));
    await show();
    await screen.findByTestId("tracker-ring");
    expect(within(ring()).getByText("$50.00")).toBeInTheDocument();
  });

  it("leaves a window with nothing logged to its empty state", async () => {
    fetchTransactions.mockResolvedValue([]);
    await show();
    expect(await screen.findByText(/Nothing logged|Nothing to Track/i)).toBeInTheDocument();
    expect(screen.queryByText("Overspent")).not.toBeInTheDocument();
  });
});

describe("a term cycle", () => {
  it("budgets from the cycle's allowance, not the income logged in it", async () => {
    await show();
    // $1,272.25 − $109.50, the same figure home shows. Reading the $2,200
    // top-up instead gave $2,090.50. The ring legend is the one place it shows
    // now that the foot tile is gone; the point is the page uses the
    // allowance-based figure, not the logged-income one.
    const shown = await screen.findAllByText("$1,162.75");
    expect(shown.length).toBe(1);
    expect(screen.queryByText("$2,090.50")).not.toBeInTheDocument();
  });

  it("calls itself a monthly tracker, because a cycle is a month", async () => {
    await show();
    expect(screen.getByText("Monthly Tracker")).toBeInTheDocument();
    // The date also captions the daily-spending card below.
    expect(screen.getAllByText("September 2026").length).toBeGreaterThan(0);
    expect(screen.queryByText("Period Tracker")).not.toBeInTheDocument();
  });

  it("lists what each month of the allowance gets", async () => {
    await show();
    // Priced months read as they were; the ones still to come can't be, so
    // they're shown at this month's rate.
    expect(screen.getByText("Jul")).toBeInTheDocument();
    expect(screen.getByText("$797.56")).toBeInTheDocument();
    expect(screen.getByText("$852.68")).toBeInTheDocument();
    // Sep + Oct/Nov/Dec in the grid, plus the donut card's total row — the
    // month's share is what its Unspent and Spent add up to.
    expect(screen.getAllByText("$1,272.25").length).toBe(5);
    expect(screen.getByText(/Dashed months are at this month/)).toBeInTheDocument();
  });

  it("tells a screen reader which month is current, not just a colour", async () => {
    await show();
    // The highlight carries it visually; this carries it to anyone listening.
    // Scoped to the marker itself: "Sep" also appears as the calendar's
    // month tag further down the page.
    const marker = screen.getByText("(this month)");
    expect(marker.parentElement.textContent).toContain("Sep");
  });

  it("drops the projection note once every month is priced", async () => {
    mockPeriod = {
      ...termPeriod(),
      history: [
        { start: "2026-09-01", end: "2026-09-30", funding: 1272.25 },
      ],
    };
    mockPeriod.current = { ...termPeriod().current, cycle: 1, cycles: 1 };
    await show();
    expect(screen.queryByText(/Dashed months are at/)).not.toBeInTheDocument();
  });

  it("shows where the whole allowance stands next to the month", async () => {
    await show();
    expect(screen.getByText("Your Allowance")).toBeInTheDocument();
    expect(screen.getByText("Month 3 of 6")).toBeInTheDocument();
    expect(screen.getByText("$4,979.49")).toBeInTheDocument();
    expect(screen.getByText(/left of \$6,985\.33/)).toBeInTheDocument();
  });

  it("keeps the term caption to one line", async () => {
    await show();
    // "with 3 months to go after this one" is what the "Month 3 of 6" chip
    // five lines above already says, and it was what wrapped the line.
    expect(screen.getByText("$2,005.84 spent since it started.")).toBeInTheDocument();
    expect(screen.queryByText(/months to go/)).not.toBeInTheDocument();
  });

  it("takes finished months' savings out of what's left", async () => {
    // July and August set $300 aside each. It left the allowance when those
    // months ended, so it isn't left to spend — and the caption says where it
    // went rather than letting $600 go missing between the two figures.
    mockPeriod = termPeriod();
    mockPeriod.term = { ...mockPeriod.term, saved: 600, left: 4379.49 };
    await show();
    expect(screen.getByText("$4,379.49")).toBeInTheDocument();
    expect(
      screen.getByText("$2,005.84 spent and $600.00 saved so far.")
    ).toBeInTheDocument();
  });

  it("marks the last month on the chip the months-to-go line used to", async () => {
    mockPeriod = { ...termPeriod() };
    mockPeriod.current = { ...termPeriod().current, cycle: 6, cycles: 6 };
    await show();
    expect(screen.getByText(/Month 6 of 6 · last/)).toBeInTheDocument();
  });

  it("labels the ring's total as the allowance, not income", async () => {
    await show();
    // The ring reads "% Left / % Unspent"; its total row names the base. In
    // term mode that base is the cycle's slice of the allowance, so calling it
    // "Income" (money logged in the cycle) would be wrong — the lump sum
    // arrived months earlier.
    expect(screen.getByText("Allowance")).toBeInTheDocument();
    expect(screen.queryByText("Income")).not.toBeInTheDocument();
  });

  // The foot "Unspent/Spent … of allowance" tiles were removed: they restated
  // the ring on a different (income) base, which put two green figures for the
  // same month on one screen. The ring's own "Allowance" total row carries the
  // allowance wording now — asserted just above.
});

describe("outside term mode", () => {
  beforeEach(() => {
    mockPeriod = monthPeriod();
  });

  it("still budgets from logged income", async () => {
    await show();
    // $2,200 in, $109.50 out. No target in this fixture, so the ring's
    // "Unspent" legend is income − spent — the only place it appears now that
    // the foot tile that restated it is gone.
    expect((await screen.findAllByText("$2,090.50")).length).toBe(1);
  });

  it("shows no allowance card and keeps the income wording", async () => {
    await show();
    expect(screen.queryByText("Your Allowance")).not.toBeInTheDocument();
    // The income wording now lives on the ring's total row, not the removed
    // "% of income" tiles.
    expect(screen.getAllByText("Income").length).toBeGreaterThan(0);
  });

  it("still says Period Tracker in days mode", async () => {
    mockPeriod = { ...monthPeriod(), mode: "days", noun: "period" };
    await show();
    expect(screen.getByText("Period Tracker")).toBeInTheDocument();
  });
});

// A window running with nothing in it used to render the whole page anyway: an
// empty donut, a savings-target prompt, a calendar of $0.00 days, an empty
// category card and two "$0.00 · 0% of income" tiles. Five cards, all honest,
// none useful — and three of them told the reader to go to the Transactions
// page while the + button sat on this one.
describe("a window with nothing in it", () => {
  const showEmpty = async (period = monthPeriod()) => {
    mockPeriod = period;
    fetchTransactions.mockResolvedValue([]);
    fetchStreak.mockResolvedValue(null);
    render(
      <MemoryRouter>
        <TrackerPage />
      </MemoryRouter>
    );
    return screen.findByText("Nothing to Track Yet");
  };

  it("shows one empty state rather than five empty cards", async () => {
    await showEmpty();
    expect(screen.queryByText("Daily Spending")).not.toBeInTheDocument();
    expect(screen.queryByText("Spending by Category")).not.toBeInTheDocument();
    expect(screen.queryByText(/Unspent This Month/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Spent This Month/)).not.toBeInTheDocument();
  });

  it("doesn't ask for a savings target before there's anything to save from", async () => {
    await showEmpty();
    expect(screen.queryByText(/No target for/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Set Target/ })).not.toBeInTheDocument();
  });

  it("offers the entry sheet rather than naming another page", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await showEmpty();
    await user.click(screen.getByRole("button", { name: /Add Your First Entry/ }));
    expect(openAdd).toHaveBeenCalledWith("income");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });

  it("keeps the way through to the history", async () => {
    await showEmpty();
    // Via the This period / History toggle, which sits above the empty state
    // so history is reachable before anything is logged this period.
    expect(screen.getByRole("tab", { name: "History" })).toBeInTheDocument();
  });

  it("still renders the page once a single entry exists", async () => {
    mockPeriod = monthPeriod();
    fetchTransactions.mockResolvedValue([txns[1]]);
    fetchStreak.mockResolvedValue(null);
    render(
      <MemoryRouter>
        <TrackerPage />
      </MemoryRouter>
    );
    expect(await screen.findByText("Daily Spending")).toBeInTheDocument();
    expect(screen.queryByText("Nothing to Track Yet")).not.toBeInTheDocument();
  });
});

// Home, Tracker and Plan all render "there is no window". They had drifted into
// three answers, which term mode made obvious: Home called it an allowance term
// while the other two called it a budget period, for the same missing thing.
describe("naming the missing window", () => {
  const showNoWindow = async (mode) => {
    mockPeriod = {
      loading: false, mode, noun: mode === "days" ? "period" : "month",
      status: "none", current: null, term: null, history: [], refresh: vi.fn(),
    };
    fetchTransactions.mockResolvedValue([]);
    fetchStreak.mockResolvedValue(null);
    render(
      <MemoryRouter>
        <TrackerPage />
      </MemoryRouter>
    );
  };

  it("says allowance term in term mode, as Home does", async () => {
    await showNoWindow("term");
    expect(await screen.findByText("No Allowance Term Set Up Yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Term" })).toBeInTheDocument();
  });

  it("says budget period in days mode, as Home does", async () => {
    await showNoWindow("days");
    expect(await screen.findByText("No Budget Period Running Yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Period" })).toBeInTheDocument();
  });

  // Home guards the same thing: the page subheading used to name the missing
  // window too, so the reader was told about it twice, three lines apart.
  it("doesn't ask twice", async () => {
    await showNoWindow("days");
    await screen.findByText("No Budget Period Running Yet");
    expect(screen.getAllByText(/No Budget Period Running/)).toHaveLength(1);
  });
});

describe("when the budget period isn't known", () => {
  const guess = (over = {}) => ({
    loading: false,
    mode: "month",
    noun: "period",
    status: "active",
    current: null,
    term: null,
    history: [],
    unknown: true,
    failed: true,
    refresh: vi.fn(),
    ...over,
  });
  const open = (period) => {
    mockPeriod = period;
    render(
      <MemoryRouter>
        <TrackerPage />
      </MemoryRouter>
    );
  };

  it("says the period couldn't load, under a title that names no mode", async () => {
    const refresh = vi.fn();
    open(guess({ refresh }));
    expect(screen.getByText("Couldn't Load Your Budget Period")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tracker" })).toBeInTheDocument();
    expect(screen.queryByText("No Budget Period Running Yet")).not.toBeInTheDocument();
    await (await import("@testing-library/user-event")).default
      .setup()
      .click(screen.getByRole("button", { name: "Try Again" }));
    expect(refresh).toHaveBeenCalled();
  });

  it("claims neither a mode nor a missing window while loading", () => {
    open(guess({ failed: false }));
    expect(screen.getByRole("heading", { name: "Tracker" })).toBeInTheDocument();
    expect(screen.queryByText("No Budget Period Running Yet")).not.toBeInTheDocument();
    expect(screen.queryByText("Couldn't Load Your Budget Period")).not.toBeInTheDocument();
  });
});
