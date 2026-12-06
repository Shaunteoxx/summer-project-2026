// Calendar/chart paging for long budget periods.
//
// A 151-day period is 22 grid rows and 151 bars if it isn't split, so it pages
// by calendar month above a threshold. Both views share one page so switching
// between them keeps your place.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import * as fit from "@/lib/fit";

vi.mock("@/lib/fit", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, fitPairCss: vi.fn(real.fitPairCss), fitBesideCss: vi.fn(real.fitBesideCss) };
});
// Deterministic "today" — the component reads it to decide which page opens
// and which days are still in the future.
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-09-15",
}));
// These only supply colours and category icons; neither is under test here,
// and mocking them keeps the component out of the app's provider tree.
vi.mock("@/hooks/useChartColors", () => ({
  useChartColors: () => ({
    grid: "#eee", axis: "#888", cursor: "#eee", primary: "#0a0", spent: "#666",
    over: "#c00", tooltipBg: "#fff", tooltipBorder: "#ddd", tooltipText: "#000",
  }),
}));
vi.mock("@/hooks/useCategories", () => ({
  useCategories: () => ({ getCategory: () => ({ color: "#666", icon: () => null }) }),
}));

import DailySpendingCard from "@/components/DailySpendingCard";
import { periodDayList, periodEnd } from "@/lib/period";

const makePeriod = (start, days) => ({ start, end: periodEnd(start, days), days });

/** One `spent` entry per elapsed day, as the streak endpoint supplies. */
const makePeriodDays = (period, spendByDay = {}) =>
  periodDayList(period)
    .filter((d) => d <= "2026-09-15")
    .map((date) => ({ date, spent: spendByDay[date] ?? 0, budget: 20, status: "win" }));

const renderCard = (period, spendByDay = {}) =>
  render(
    <DailySpendingCard
      transactions={[]}
      income={3000}
      period={period}
      periodDays={makePeriodDays(period, spendByDay)}
      todayBudget={20}
    />
  );

const pageLabel = () => screen.getByLabelText("Previous month").parentElement.querySelector("p").textContent;
const pageMeta = () =>
  screen.getByLabelText("Previous month").parentElement.querySelectorAll("p")[1].textContent;
const dayButtons = () =>
  screen.getAllByRole("button").filter((b) => /^\d+ \w{3}/.test(b.getAttribute("aria-label") ?? ""));

beforeEach(() => localStorage.clear());

describe("the calendar hint", () => {
  it("says a tap shows spending, in ADR 0036's words", () => {
    renderCard({ start: "2026-09-01", end: "2026-09-30" });
    expect(screen.getByText("Tap a day to see its spending.")).toBeInTheDocument();
    expect(screen.queryByText(/to see its transactions/)).not.toBeInTheDocument();
  });
});

describe("short periods", () => {
  it("show no pager, even when they straddle a month", () => {
    // 34 days is only ~6 rows; seeing the whole thing at once beats paging it.
    renderCard(makePeriod("2026-08-25", 34), { "2026-09-01": 12 });
    expect(screen.queryByLabelText("Previous month")).not.toBeInTheDocument();
  });

  it("render the whole period in one grid", () => {
    renderCard(makePeriod("2026-09-01", 20), { "2026-09-02": 12 });
    expect(dayButtons()).toHaveLength(20);
  });
});

describe("long periods", () => {
  // 1 Aug -> 29 Dec, 151 days: Aug, Sep, Oct, Nov, Dec.
  const long = makePeriod("2026-08-01", 151);
  const spend = { "2026-08-04": 25, "2026-09-02": 40, "2026-09-10": 15 };

  it("page by calendar month", () => {
    renderCard(long, spend);
    expect(pageMeta()).toMatch(/of 5$/);
  });

  it("open on the page containing today, not the first page", () => {
    renderCard(long, spend);
    expect(pageLabel()).toBe("September 2026");
    expect(pageMeta()).toMatch(/^\$55\.00 · 2 of 5/);
  });

  it("show only that month's days", () => {
    renderCard(long, spend);
    expect(dayButtons()).toHaveLength(30); // September
  });

  it("step backwards and forwards", async () => {
    renderCard(long, spend);
    await userEvent.click(screen.getByLabelText("Previous month"));
    expect(pageLabel()).toBe("August 2026");
    expect(dayButtons()).toHaveLength(31);
    expect(pageMeta()).toMatch(/^\$25\.00 · 1 of 5/);

    await userEvent.click(screen.getByLabelText("Next month"));
    await userEvent.click(screen.getByLabelText("Next month"));
    expect(pageLabel()).toBe("October 2026");
    expect(dayButtons()).toHaveLength(31);
  });

  it("disable the arrows at each end", async () => {
    renderCard(long, spend);
    await userEvent.click(screen.getByLabelText("Previous month"));
    expect(screen.getByLabelText("Previous month")).toBeDisabled();
    expect(screen.getByLabelText("Next month")).toBeEnabled();

    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByLabelText("Next month"));
    expect(pageLabel()).toBe("December 2026");
    expect(screen.getByLabelText("Next month")).toBeDisabled();
  });

  it("total per page, while the header keeps the whole period's total", () => {
    renderCard(long, spend);
    // Page total is September's $55; the card header still reports all $80.
    expect(pageMeta()).toMatch(/^\$55\.00/);
    expect(screen.getByText("$80.00")).toBeInTheDocument();
  });

  it("names the bar chart and points to the Calendar view for the figures (N3)", async () => {
    renderCard(long, spend);
    await userEvent.click(screen.getByLabelText("Chart view"));
    const chart = await screen.findByRole("img", { name: /daily spending/i });
    expect(chart).toHaveAccessibleName(/calendar view/i);
  });

  it("keep the page when switching to the chart and back", async () => {
    renderCard(long, spend);
    await userEvent.click(screen.getByLabelText("Previous month"));
    expect(pageLabel()).toBe("August 2026");

    await userEvent.click(screen.getByLabelText("Chart view"));
    expect(pageLabel()).toBe("August 2026");
    expect(dayButtons()).toHaveLength(0); // grid is gone, pager remains

    await userEvent.click(screen.getByLabelText("Calendar view"));
    expect(pageLabel()).toBe("August 2026");
    expect(dayButtons()).toHaveLength(31);
  });

  it("drop the in-cell month tags once paging names the month", () => {
    renderCard(long, spend);
    expect(screen.queryByText("Sep")).not.toBeInTheDocument();
    expect(pageLabel()).toBe("September 2026");
  });

  it("mark days after today as future on the current page", () => {
    renderCard(long, spend);
    // Today is 15 Sep, so 16-30 Sep are future and not tappable.
    const disabled = dayButtons().filter((b) => b.hasAttribute("disabled"));
    expect(disabled).toHaveLength(15);
  });
});

describe("period boundaries", () => {
  it("counts a partial trailing month as its own page", () => {
    // 1 Aug + 100 days -> 8 Nov, so November contributes only 8 days.
    renderCard(makePeriod("2026-08-01", 100), { "2026-09-02": 10 });
    expect(pageMeta()).toMatch(/of 4$/);
  });

  it("pages a period that starts mid-month", () => {
    renderCard(makePeriod("2026-08-20", 60), { "2026-09-02": 10 });
    expect(pageLabel()).toBe("September 2026");
    // August contributes 20-31 only.
    expect(dayButtons()).toHaveLength(30);
  });
});

describe("income", () => {
  // A month with an allowance on the 1st, lunch the same day, and a refund
  // on the 3rd with no spending.
  const period = makePeriod("2026-09-01", 30);
  const transactions = [
    { _id: "a", type: "income", amount: 1200, date: "2026-09-01T00:00:00.000Z", description: "Allowance", category: "Pocket money" },
    { _id: "b", type: "expense", amount: 8.5, date: "2026-09-01T00:00:00.000Z", description: "Lunch", category: "Food" },
    { _id: "c", type: "income", amount: 30, date: "2026-09-03T00:00:00.000Z", description: "Refund", category: "Other" },
  ];

  // Stats' shape: no budgets, so day amounts come from the transactions.
  const renderStats = () =>
    render(<DailySpendingCard transactions={transactions} period={period} />);

  it("stays out of the spending totals", () => {
    renderStats();
    // Header total and the day's own figure are the $8.50 lunch only.
    expect(screen.getAllByText("$8.50").length).toBeGreaterThan(0);
    expect(screen.queryByText("$1,208.50")).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("1 Sep: spent $8.50, income $1,200.00")
    ).toBeInTheDocument();
  });

  it("adds a legend entry for the marker in calendar view only", async () => {
    renderStats();
    expect(screen.getByText("Income Logged")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Chart view"));
    expect(screen.queryByText("Income Logged")).not.toBeInTheDocument();
  });

  it("lists the day's income under the spending in its sheet", async () => {
    renderStats();
    await userEvent.click(screen.getByLabelText(/^1 Sep:/));
    await userEvent.click(screen.getByTestId("day-strip"));

    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Lunch")).toBeInTheDocument();
    expect(within(sheet).getByText("Income")).toBeInTheDocument();
    expect(within(sheet).getByText("Allowance")).toBeInTheDocument();
    expect(within(sheet).getByText("+$1,200.00")).toHaveClass("text-positive");
    // The Spent figure at the top is still spending only.
    expect(within(sheet).getByText("Spent").nextSibling).toHaveTextContent("$8.50");
  });

  it("opens an income-only day with no spending and its income listed", async () => {
    renderStats();
    await userEvent.click(screen.getByLabelText("3 Sep: spent $0.00, income $30.00"));
    await userEvent.click(screen.getByTestId("day-strip"));

    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("No spending logged this day.")).toBeInTheDocument();
    expect(within(sheet).getByText("+$30.00")).toBeInTheDocument();
  });

  it("doesn't mark a day without income", () => {
    renderStats();
    expect(screen.getByLabelText("2 Sep: spent $0.00")).toBeInTheDocument();
  });
});

describe("restored days", () => {
  // 1-15 Sep elapsed. The 3rd went over and was restored; the 5th went over
  // and wasn't.
  const period = makePeriod("2026-09-01", 30);
  const periodDays = makePeriodDays(period, { "2026-09-03": 45, "2026-09-05": 30 }).map(
    (d) =>
      d.date === "2026-09-03"
        ? { ...d, status: "saved" }
        : d.date === "2026-09-05"
          ? { ...d, status: "break" }
          : d
  );
  const renderRestored = () =>
    render(
      <DailySpendingCard
        transactions={[]}
        income={3000}
        period={period}
        periodDays={periodDays}
        todayBudget={20}
      />
    );

  it("takes the restore from the streak, so the day stops being red", () => {
    renderRestored();
    expect(
      screen.getByLabelText("3 Sep: spent $45.00, over budget, restored")
    ).toHaveClass("hatch-restored");
    expect(screen.getByLabelText("5 Sep: spent $30.00, over budget")).toHaveClass("ring-1");
  });

  it("names it in the legend in calendar view only", async () => {
    renderRestored();
    expect(screen.getByText("Restored")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Chart view"));
    expect(screen.queryByText("Restored")).not.toBeInTheDocument();
  });

  it("keeps the overspend in the day's sheet", async () => {
    renderRestored();
    await userEvent.click(screen.getByLabelText(/^3 Sep:/));
    await userEvent.click(screen.getByTestId("day-strip"));
    const line = within(screen.getByRole("dialog")).getByText("Restored · $25.00 Over Budget");
    expect(line).toHaveClass("text-positive");
  });

  it("says Over Budget for a day that wasn't restored", async () => {
    renderRestored();
    await userEvent.click(screen.getByLabelText(/^5 Sep:/));
    await userEvent.click(screen.getByTestId("day-strip"));
    const line = within(screen.getByRole("dialog")).getByText("$10.00 Over Budget");
    expect(line).toHaveClass("text-negative");
  });
});

// ADR 0014: cells carry only the date and the verdict. A tapped day shows its
// figures in the strip under the calendar, and the strip opens the day sheet.
describe("the selected-day strip", () => {
  const strip = () => screen.getByTestId("day-strip");
  const cell = (label) => screen.getByLabelText(label);
  const line = (text) => within(strip()).getByText(text);
  const entry = (id, ymd, amount, type = "expense") => ({
    _id: id,
    type,
    amount,
    date: `${ymd}T00:00:00.000Z`,
    description: `Entry ${id}`,
    category: "Food",
  });

  const period = makePeriod("2026-09-01", 30);
  const transactions = [
    entry("a", "2026-09-08", 30),
    entry("b", "2026-09-08", 9.8),
    entry("c", "2026-09-08", 100, "income"),
    entry("d", "2026-09-15", 4.5),
  ];
  const spend = { "2026-09-08": 39.8, "2026-09-15": 4.5 };
  const renderStrip = (props = {}) =>
    render(
      <DailySpendingCard
        transactions={transactions}
        income={3000}
        period={period}
        periodDays={makePeriodDays(period, spend)}
        todayBudget={20}
        {...props}
      />
    );

  it("starts on today", () => {
    renderStrip();
    expect(line("Tue 15 Sep")).toBeInTheDocument();
    expect(line("$4.50")).toBeInTheDocument();
    expect(line("Within that day's $20.00 budget · 1 entry")).toBeInTheDocument();
    expect(cell("15 Sep: spent $4.50, within budget")).toHaveAttribute("aria-pressed", "true");
  });

  it("prints no amounts in the cells", () => {
    renderStrip();
    expect(cell("8 Sep: spent $39.80, over budget, income $100.00")).toHaveTextContent(/^8$/);
    expect(cell("15 Sep: spent $4.50, within budget")).toHaveTextContent(/^15$/);
  });

  it("moves to the tapped day without opening the sheet", async () => {
    renderStrip();
    await userEvent.click(cell("8 Sep: spent $39.80, over budget, income $100.00"));

    expect(line("Tue 8 Sep")).toBeInTheDocument();
    expect(line("$39.80")).toHaveClass("text-negative");
    expect(line("$19.80 over that day's $20.00 budget · 3 entries")).toBeInTheDocument();
    expect(cell("8 Sep: spent $39.80, over budget, income $100.00")).toHaveAttribute("aria-pressed", "true");
    expect(cell("15 Sep: spent $4.50, within budget")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens the day sheet from the strip", async () => {
    renderStrip();
    await userEvent.click(cell("8 Sep: spent $39.80, over budget, income $100.00"));
    await userEvent.click(strip());

    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Entry a")).toBeInTheDocument();
    expect(within(sheet).queryByText("Entry d")).not.toBeInTheDocument();
  });

  it("describes a $0 day", async () => {
    renderStrip();
    await userEvent.click(cell("2 Sep: spent $0.00, within budget"));
    expect(line("$0.00")).toBeInTheDocument();
    expect(line("Within that day's $20.00 budget · No entries")).toBeInTheDocument();
  });

  it("describes a restored day", async () => {
    renderStrip({
      periodDays: makePeriodDays(period, spend).map((d) =>
        d.date === "2026-09-08" ? { ...d, status: "saved" } : d
      ),
    });
    await userEvent.click(cell("8 Sep: spent $39.80, over budget, restored, income $100.00"));
    expect(line("Restored · $19.80 over that day's $20.00 budget · 3 entries")).toBeInTheDocument();
    expect(line("$39.80")).not.toHaveClass("text-negative");
  });

  it("says a day before the period started had no budget", async () => {
    renderStrip({
      periodDays: makePeriodDays(period, spend).filter((d) => d.date >= "2026-09-10"),
    });
    await userEvent.click(cell("8 Sep: spent $39.80, income $100.00"));
    expect(line("No budget that day · 3 entries")).toBeInTheDocument();
  });

  // No streak figures at all (Stats, or the streak request failing) isn't the
  // same as knowing a day had no budget, so the strip doesn't claim it.
  it("says nothing about budgets when there are none to know", () => {
    renderStrip({ periodDays: [], income: 0 });
    expect(line("1 entry")).toBeInTheDocument();
    expect(line("$4.50")).toBeInTheDocument();
    expect(strip()).not.toHaveTextContent("budget");
  });

  it("keeps a huge amount whole", () => {
    renderStrip({
      periodDays: makePeriodDays(period, { "2026-09-15": 123456789.5 }),
    });
    expect(line("$123,456,789.50")).toBeInTheDocument();
    expect(line("$123,456,769.50 over that day's $20.00 budget · 1 entry")).toBeInTheDocument();
  });

  it("selects the first and last day of a month", async () => {
    renderStrip({
      period: makePeriod("2026-08-01", 31),
      transactions: [entry("h", "2026-08-15", 3)],
      periodDays: [],
      income: 0,
    });
    // No today on this page, so nothing is selected until a day is tapped.
    expect(screen.queryByTestId("day-strip")).not.toBeInTheDocument();
    await userEvent.click(cell("1 Aug: spent $0.00"));
    expect(screen.queryByTestId("day-strip")).toBeInTheDocument();
    expect(line("Sat 1 Aug")).toBeInTheDocument();
    await userEvent.click(cell("31 Aug: spent $0.00"));
    expect(line("Mon 31 Aug")).toBeInTheDocument();
  });

  it("handles a month starting on the last weekday column, and February", async () => {
    // 1 Aug 2026 is a Saturday; February 2026 has 28 days.
    const feb = renderStrip({
      period: makePeriod("2026-02-01", 28),
      transactions: [entry("e", "2026-02-28", 12)],
      periodDays: [],
      income: 0,
    });
    expect(dayButtons()).toHaveLength(28);
    await userEvent.click(cell("28 Feb: spent $12.00"));
    expect(line("Sat 28 Feb")).toBeInTheDocument();
    feb.unmount();

    renderStrip({
      period: makePeriod("2026-08-01", 31),
      transactions: [entry("f", "2026-08-01", 7)],
      periodDays: [],
      income: 0,
    });
    await userEvent.click(cell("1 Aug: spent $7.00"));
    expect(line("Sat 1 Aug")).toBeInTheDocument();
  });

  it("names the year of a day outside this one", async () => {
    renderStrip({
      period: makePeriod("2025-12-01", 31),
      transactions: [entry("g", "2025-12-31", 7)],
      periodDays: [],
      income: 0,
    });
    await userEvent.click(cell("31 Dec: spent $7.00"));
    expect(line("Wed 31 Dec 2025")).toBeInTheDocument();
  });

  it("goes with the page: no strip for a day that isn't on it", async () => {
    renderStrip({ period: makePeriod("2026-08-01", 151) });
    expect(line("Tue 15 Sep")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Previous month"));
    expect(screen.queryByTestId("day-strip")).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Next month"));
    expect(line("Tue 15 Sep")).toBeInTheDocument();
  });

  it("is a calendar thing: the chart has none", async () => {
    renderStrip();
    await userEvent.click(screen.getByLabelText("Chart view"));
    expect(screen.queryByTestId("day-strip")).not.toBeInTheDocument();
  });

  it("is absent in a month with no entries", () => {
    renderStrip({ transactions: [], periodDays: makePeriodDays(period) });
    expect(screen.getByText(/^No spending logged yet this period\./)).toBeInTheDocument();
    expect(screen.queryByTestId("day-strip")).not.toBeInTheDocument();
  });
});

// Ticket 107 (ADR 0035): the day sheet's two header figures step down, then
// stack; they never collide. jsdom has no layout, so these pin the structure
// and the sizing rule; the measured sizes are in the ticket's report.
describe("the day sheet's header figures", () => {
  const period = makePeriod("2026-09-01", 30);
  const open = async (spent) => {
    render(
      <DailySpendingCard
        transactions={[]}
        income={3000}
        period={period}
        periodDays={makePeriodDays(period, { "2026-09-15": spent })}
        todayBudget={20}
      />
    );
    await userEvent.click(screen.getByTestId("day-strip"));
    return within(screen.getByRole("dialog"));
  };

  beforeEach(() => vi.clearAllMocks());

  it("wrap, and are each sized to share the line with the other", async () => {
    const sheet = await open(1e9);
    const spent = sheet.getByText("$1,000,000,000.00");
    const budget = sheet.getByText("$20.00");
    const row = spent.parentElement.parentElement;

    expect(budget.parentElement.parentElement).toBe(row);
    expect(row).toHaveClass("flex-wrap", "gap-x-3");
    expect(row).toHaveStyle({ containerType: "inline-size" });
    expect(fit.fitPairCss).toHaveBeenCalledWith(
      "$1,000,000,000.00",
      expect.objectContaining({ max: 19, gap: 12, other: "$20.00" })
    );
    expect(fit.fitPairCss).toHaveBeenCalledWith(
      "$20.00",
      expect.objectContaining({ max: 19, gap: 12, other: "$1,000,000,000.00" })
    );
  });

  it("sizes a lone figure on a day with no budget", async () => {
    render(<DailySpendingCard transactions={[{ _id: "a", type: "expense", amount: 1e9, date: "2026-09-15T00:00:00.000Z", description: "Rent", category: "Home" }]} period={period} />);
    await userEvent.click(screen.getByTestId("day-strip"));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.queryByText("Budget That Day")).not.toBeInTheDocument();
    expect(fit.fitPairCss).not.toHaveBeenCalled();
    expect(fit.fitBesideCss).toHaveBeenCalledWith("$1,000,000,000.00", expect.objectContaining({ max: 19, reserve: 0 }));
  });
});

// Ticket 110 (ADR 0035): a name in the day sheet wraps to two lines, then ends
// in an ellipsis, as the ledger's does.
describe("the day sheet's entry names", () => {
  it("wrap to two lines rather than cutting at one", async () => {
    const description = "Chicken rice with extra egg and a large iced barley from the stall near block 512";
    render(
      <DailySpendingCard
        transactions={[{ _id: "a", type: "expense", amount: 6, date: "2026-09-15T00:00:00.000Z", description, category: "Food" }]}
        period={makePeriod("2026-09-01", 30)}
      />
    );
    await userEvent.click(screen.getByTestId("day-strip"));
    const name = within(screen.getByRole("dialog")).getByText(description);
    expect(name).toHaveClass("line-clamp-2", "break-words");
    expect(name).not.toHaveClass("truncate");
  });
});

// Ticket 115 (ADR 0035): a category wraps to two lines, then ends in an
// ellipsis, as the ledger's meta line does, so it can't run out of the card.
describe("the day sheet's category line", () => {
  it("wraps to two lines, even with no space to break at", async () => {
    const category = "Supercalifragilisticexpialidocious1234ab";
    render(
      <DailySpendingCard
        transactions={[{ _id: "a", type: "expense", amount: 6, date: "2026-09-15T00:00:00.000Z", description: "Lunch", category }]}
        period={makePeriod("2026-09-01", 30)}
      />
    );
    await userEvent.click(screen.getByTestId("day-strip"));
    expect(within(screen.getByRole("dialog")).getByText(category)).toHaveClass("line-clamp-2", "break-words");
  });
});

// Ticket 114 (ADR 0035): the day strip's amount is never broken. It steps down
// beside the date, then takes its own line.
describe("the day strip's amount", () => {
  it.each([
    [0, "$0.00"],
    [123456, "$123,456.00"],
    [1e9, "$1,000,000,000.00"],
  ])("is sized beside the date, never broken (%s)", (spent, text) => {
    vi.clearAllMocks();
    const period = makePeriod("2026-09-01", 30);
    render(
      <DailySpendingCard
        transactions={[{ _id: "a", type: "expense", amount: 1, date: "2026-09-15T00:00:00.000Z", description: "Kopi", category: "Food" }]}
        income={3000}
        period={period}
        periodDays={makePeriodDays(period, { "2026-09-02": 5, "2026-09-15": spent })}
        todayBudget={20}
      />
    );
    const amount = within(screen.getByTestId("day-strip")).getByText(text);
    expect(amount).not.toHaveClass("break-all");
    expect(amount).not.toHaveClass("break-words");
    expect(amount.parentElement).toHaveClass("flex-wrap");
    expect(amount.parentElement).toHaveStyle({ containerType: "inline-size" });
    // "Tue 15 Sep" at 15px, plus the row's 12px gap.
    expect(fit.fitBesideCss).toHaveBeenCalledWith(text, expect.objectContaining({ max: 15, reserve: 102 }));
  });
});

// Ticket 117: scrolling the entry list past either end scrolls nothing else.
describe("the day sheet's entry list", () => {
  it("keeps its scroll to itself", async () => {
    render(
      <DailySpendingCard
        transactions={[{ _id: "a", type: "expense", amount: 6, date: "2026-09-15T00:00:00.000Z", description: "Lunch", category: "Food" }]}
        period={makePeriod("2026-09-01", 30)}
      />
    );
    await userEvent.click(screen.getByTestId("day-strip"));
    const list = within(screen.getByRole("dialog")).getByText("Lunch").closest(".overflow-y-auto");
    expect(list).toHaveClass("max-h-64", "overscroll-contain");
  });
});
