// The Plan page's empty state, which three different situations reach through
// the same `income <= 0` door.
//
// The button in this empty state is the way in to what the page is missing:
// it opens the add sheet on Income, where the dock's + starts on Expense. It
// used to navigate to /transactions with no state, which dropped the reader
// on the ledger with nothing open — a dead end dressed as an action.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-09-06",
}));

const fetchHomeStats = vi.fn();
const fetchStreak = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchHomeStats: (...a) => fetchHomeStats(...a),
  fetchStreak: (...a) => fetchStreak(...a),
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

vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value) => value }));

let mockPeriod;
vi.mock("@/hooks/useBudgetPeriod", () => ({
  useBudgetPeriod: () => mockPeriod,
}));

import PlanPage, { DynamicDailyHero } from "@/pages/PlanPage";

const month = {
  id: "m",
  start: "2026-09-01",
  end: "2026-09-30",
  days: 30,
  daysLeft: 25,
};

const stats = (over = {}) => ({
  username: "sam",
  mode: "month",
  status: "active",
  period: month,
  periodIncome: 0,
  periodFunding: null,
  periodExpenses: 0,
  periodSavings: 0,
  leftToSpend: 0,
  percentageSaved: 0,
  ...over,
});

const show = async (statsOver = {}, period) => {
  mockPeriod = period ?? {
    loading: false,
    mode: "month",
    noun: "month",
    status: "active",
    current: month,
    term: null,
    history: [],
  };
  fetchHomeStats.mockResolvedValue(stats(statsOver));
  fetchStreak.mockResolvedValue(null);
  render(
    <MemoryRouter>
      <PlanPage />
    </MemoryRouter>
  );
  return screen.findByText("Plan");
};

beforeEach(() => {
  navigate.mockReset();
  fetchHomeStats.mockReset();
  fetchStreak.mockReset();
});

describe("with nothing logged", () => {
  it("calls the next entry the first one", async () => {
    await show();
    expect(await screen.findByText("Nothing Logged Yet")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Add Your First Entry/ })
    ).toBeInTheDocument();
  });

  it("opens the sheet rather than dropping the reader on the ledger", async () => {
    const user = userEvent.setup();
    await show();
    await user.click(
      await screen.findByRole("button", { name: /Add Your First Entry/ })
    );
    // The whole point: /transactions on its own opens nothing, and there is no
    // + button on this page to fall back to.
    expect(openAdd).toHaveBeenCalledWith("income");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });
});

describe("with expenses but no income", () => {
  it("doesn't call it a first entry, because it isn't one", async () => {
    await show({ periodExpenses: 148.2 });
    expect(await screen.findByText("No Income This Month")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add Income/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Add Your First Entry/ })
    ).not.toBeInTheDocument();
  });

  it("still opens the sheet on income", async () => {
    const user = userEvent.setup();
    await show({ periodExpenses: 148.2 });
    await user.click(await screen.findByRole("button", { name: /Add Income/ }));
    expect(openAdd).toHaveBeenCalledWith("income");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });
});

// Income is 0 here because there is nowhere to put it. Offering to log some
// would send the reader off to do something that changes nothing.
describe("with no window running at all", () => {
  const noWindow = (mode) => ({
    loading: false,
    mode,
    noun: mode === "days" ? "period" : "month",
    status: "none",
    current: null,
    term: null,
    history: [],
  });

  it("points at the period, not at income", async () => {
    await show({ period: null }, noWindow("days"));
    expect(
      await screen.findByText("No Budget Period Running Yet")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Period" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Add (Income|Your First Entry)/ })
    ).not.toBeInTheDocument();
  });

  it("sends you to More, where windows are set up", async () => {
    const user = userEvent.setup();
    await show({ period: null }, noWindow("days"));
    await user.click(await screen.findByRole("button", { name: "Set Up a Period" }));
    expect(navigate).toHaveBeenCalledWith("/more", {
      state: { open: "period" },
    });
  });

  it("uses term mode's vocabulary, as Home and Tracker do", async () => {
    await show({ period: null }, noWindow("term"));
    expect(
      await screen.findByText("No Allowance Term Set Up Yet")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Term" })).toBeInTheDocument();
  });
});

describe("with income logged", () => {
  it("shows the planners instead of an empty state", async () => {
    await show({ periodIncome: 1200, periodExpenses: 300 });
    expect(await screen.findByText("What If I Buy…")).toBeInTheDocument();
    expect(screen.queryByText("Nothing Logged Yet")).not.toBeInTheDocument();
  });

  it.each([
    "Dynamic Daily Budget",
    "What If I Buy…",
    "Pace & Forecast",
    "Savings Goal or Daily Cap",
  ])("titles a planner %s", async (title) => {
    await show({ periodIncome: 1200, periodExpenses: 300 });
    expect(await screen.findByText(title)).toBeInTheDocument();
  });
});

// A failed load must never look like an empty one: without the streak there is
// no daily budget, and $0 is not a stand-in for it.
describe("when the streak fails to load", () => {
  const funded = stats({ periodIncome: 1200, periodExpenses: 300 });
  const open = (statsResult = Promise.resolve(funded)) => {
    mockPeriod = {
      loading: false,
      mode: "month",
      noun: "month",
      status: "active",
      current: month,
      term: null,
      history: [],
    };
    fetchHomeStats.mockReturnValue(statsResult);
    render(
      <MemoryRouter>
        <PlanPage />
      </MemoryRouter>
    );
  };

  it.each([500, 429])("says so on a %i, and works nothing out from zero", async (status) => {
    fetchStreak.mockRejectedValue({ response: { status } });
    open();
    expect(await screen.findByText("Couldn't Load Your Plan")).toBeInTheDocument();
    // Loose on purpose: an absence check on the exact title would pass if the
    // title changed, so it matches any casing of the words.
    expect(screen.queryByText(/what if i buy/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Nothing Logged Yet")).not.toBeInTheDocument();
  });

  it.each([
    [500, "Check your connection and try again."],
    [429, "The server is busy. Try again in a moment."],
  ])("on a %i the body reads: %s", async (status, body) => {
    fetchStreak.mockRejectedValue({ response: { status } });
    open();
    expect(await screen.findByText(body)).toBeInTheDocument();
  });

  it("says the same when the month's figures are what failed", async () => {
    fetchStreak.mockResolvedValue({ today: { budget: 36, spent: 6 } });
    const rejected = Promise.reject({ response: { status: 500 } });
    rejected.catch(() => {});
    open(rejected);
    expect(await screen.findByText("Couldn't Load Your Plan")).toBeInTheDocument();
    expect(screen.queryByText("Nothing Logged Yet")).not.toBeInTheDocument();
  });

  it("loads the planners on Try Again, with the streak's budget", async () => {
    const user = userEvent.setup();
    fetchStreak
      .mockRejectedValueOnce({ response: { status: 500 } })
      .mockResolvedValue({ today: { budget: 36, spent: 6 } });
    open();
    await user.click(await screen.findByRole("button", { name: "Try Again" }));
    await user.type(await screen.findByLabelText("Price"), "10");
    expect(screen.getByText("$20.00")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't Load Your Plan")).not.toBeInTheDocument();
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
    // Derived as the provider derives it.
    pending: over.failed === false,
    ...over,
  });

  it("says the period couldn't load rather than that none is set up", async () => {
    await show({ period: null }, guess());
    expect(await screen.findByText("Couldn't Load Your Budget Period")).toBeInTheDocument();
    expect(screen.queryByText("No Budget Period Running Yet")).not.toBeInTheDocument();
  });

  it("names no month over an unfunded window", async () => {
    await show({ periodExpenses: 20 }, guess());
    expect(await screen.findByText("No Income This Period")).toBeInTheDocument();
    expect(screen.queryByText(/this month|rest of your month/i)).not.toBeInTheDocument();
  });

  it("waits while the period is still loading", async () => {
    await show({ period: null }, guess({ failed: false }));
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByText("No Budget Period Running Yet")).not.toBeInTheDocument();
    expect(screen.queryByText(/No Income/)).not.toBeInTheDocument();
  });
});

// ADR 0035: amounts are never cut. Two forecast figures share a row; with
// 8-digit amounts they shrink together (floor 12px) and, if they still don't
// fit side by side, the second drops to its own line instead of running into
// the first. jsdom has no layout, so this pins the structure that does it.
describe("the forecast figures with huge amounts", () => {
  const props = {
    income: 99_000_000,
    savings: 1_000_000,
    spentSoFar: 12_345_678,
    periodDays: 30,
    dayOfPeriod: 3,
    periodEndYmd: "2026-09-30",
    daysAfterToday: 27,
    todayBudget: 3_000_000,
    noun: "month",
  };

  it("keeps them whole, in a row that wraps them apart", async () => {
    const { PaceForecastCard } = await import("@/pages/PlanPage");
    render(<PaceForecastCard {...props} />);
    const spending = screen.getByText(/\/day$/);
    const saved = screen.getByText(/^[+−-]?\$[\d,.]+$/, { selector: "p.num" });
    const row = spending.closest("div").parentElement;
    expect(row).toHaveClass("flex-wrap");
    for (const figure of [spending, saved]) {
      expect(figure).toHaveClass("whitespace-nowrap");
      expect(figure).not.toHaveClass("truncate");
    }
    // The row is the container the size is measured against. (jsdom drops the
    // clamp()/cqw size itself; the real app shows it.)
    expect(row.style.containerType).toBe("inline-size");
  });
});

// The hero figure is the biggest thing on the page, at 40px. At 320px a figure
// of a billion ran off the right edge, and at 200% text anything did, so it
// steps down by its length and, past what any size holds, breaks rather than
// leave the screen (ADR 0035).
describe("the hero figure's size", () => {
  const hero = (income) => {
    const { container } = render(
      <DynamicDailyHero income={income} savings={0} spentSoFar={0} daysAfterToday={1} noun="month" />
    );
    return container.querySelector(".num-display");
  };

  it("stays at 40px for any amount that fits at that size", () => {
    expect(hero(1238.94).style.fontSize).toBe("");
    expect(hero(1234567.89).style.fontSize).toBe("");
    expect(hero(1234567.89).className).toContain("text-[40px]");
  });

  it("steps down as the figure grows", () => {
    expect(hero(12345678.9).style.fontSize).toBe("34px");
    expect(hero(1234567890.12).style.fontSize).toBe("28px");
  });

  it("breaks rather than runs off the screen when even the smallest step is too wide", () => {
    expect(hero(1234567.89).className).toMatch(/break-words/);
    expect(hero(1234567.89).className).toMatch(/max-w-full/);
  });
});
