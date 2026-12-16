// The streak card's states. The one that matters most is overspending: the
// daily budget is clamped to $0 there, which used to render as a calm green
// "$0.00 left to spend today" while the user was hundreds past their budget.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";

const fetchStreak = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchStreak: (...args) => fetchStreak(...args),
  restoreStreak: vi.fn(),
}));
const takeEarly = vi.fn();
vi.mock("@/lib/earlyLoad", () => ({ takeEarly: (...a) => takeEarly(...a) }));
const navigate = vi.fn();
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => navigate,
}));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
// Mutable so a test can put the card in term mode; reset in beforeEach.
const budgetPeriod = { noun: "period", mode: "days", loading: false };
vi.mock("@/hooks/useBudgetPeriod", () => ({
  useBudgetPeriod: () => budgetPeriod,
}));
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-09-15",
}));

import StreakCard from "@/components/StreakCard";

const streak = (over = {}) => ({
  hasData: true,
  hasIncome: true,
  overspentBy: 0,
  // $40/day was spread over the 106 days left, and $10 of today is gone.
  leftToSpend: 4230,
  periodSavings: 150,
  periodStatus: "active",
  period: { start: "2026-08-01", end: "2026-12-29", days: 151, daysLeft: 106, savesTotal: 15 },
  currentStreak: 5,
  longestStreak: 20,
  today: { spent: 10, budget: 40, remaining: 30, within: true },
  savesLeftThisPeriod: 15,
  restore: null,
  last7: [],
  periodDays: [],
  ...over,
});

beforeEach(() => {
  fetchStreak.mockReset();
  navigate.mockReset();
  Object.assign(budgetPeriod, { noun: "period", mode: "days", loading: false });
});

describe("drilling into the calendar", () => {
  it("opens the full period calendar on Tracker from the week strip", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    fetchStreak.mockResolvedValue(streak());
    render(<StreakCard />);
    // The seven-day row is a mini calendar; the full one lives on Tracker.
    await user.click(
      await screen.findByRole("button", { name: /Your last 7 days/i })
    );
    expect(navigate).toHaveBeenCalledWith("/tracker");
  });
});

describe("the week strip announces each day (N2)", () => {
  const days = [
    { date: "2026-09-09", status: "win" },
    { date: "2026-09-10", status: "saved" },
    { date: "2026-09-11", status: "break" },
    { date: "2026-09-12", status: "untracked" },
    { date: "2026-09-13", status: "none" },
    { date: "2026-09-14", status: "win" },
    { date: "2026-09-15", status: "today", within: false },
  ];
  const strip = async (last7) => {
    fetchStreak.mockResolvedValue(streak({ last7 }));
    render(<StreakCard />);
    return screen.findByRole("button", { name: /Your last 7 days/i });
  };

  it("describes the button with all seven dates and verdicts, formatted", async () => {
    const button = await strip(days);
    expect(button).toHaveAccessibleDescription(
      "9 Sep: within budget. 10 Sep: restored. 11 Sep: over budget. 12 Sep: not in a budget period. 13 Sep: no data. 14 Sep: within budget. 15 Sep: today, over budget."
    );
  });

  it("says today on track when it is", async () => {
    const button = await strip([{ date: "2026-09-15", status: "today", within: true }]);
    expect(button).toHaveAccessibleDescription("15 Sep: today, on track.");
  });

  it("describes fewer than seven days", async () => {
    const button = await strip(days.slice(4));
    expect(button).toHaveAccessibleDescription(
      "13 Sep: no data. 14 Sep: within budget. 15 Sep: today, over budget."
    );
  });

  it("keeps the button's name and leaks no raw ISO date to a screen reader", async () => {
    const button = await strip(days);
    expect(button).toHaveAccessibleName("Your last 7 days — see the full period calendar");
    expect(button.querySelectorAll('[role="img"]')).toHaveLength(0);
    expect(button.innerHTML).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});

describe("within budget", () => {
  it("shows what is left to spend today", async () => {
    fetchStreak.mockResolvedValue(streak());
    render(<StreakCard />);

    expect(await screen.findByText("$30.00 left to spend today")).toBeInTheDocument();
    // The forecast lives on Plan (UI review #5).
    expect(screen.queryByText(/\/day for the/)).not.toBeInTheDocument();
    expect(screen.queryByText(/days? left$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Plan with today/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/past this period's budget/)).not.toBeInTheDocument();
  });

  it("forecasts nothing once today's money is gone", async () => {
    fetchStreak.mockResolvedValue(
      streak({
        leftToSpend: 4200,
        today: { spent: 40, budget: 40, remaining: 0, within: true },
      })
    );
    render(<StreakCard />);
    expect(await screen.findByText("$0.00 left to spend today")).toBeInTheDocument();
    expect(screen.queryByText("$40.00/day for the 105 days after today.")).not.toBeInTheDocument();
  });

  it("says nothing about the last day of a period", async () => {
    fetchStreak.mockResolvedValue(
      streak({ period: { ...streak().period, daysLeft: 1 } })
    );
    render(<StreakCard />);
    await screen.findByText("$30.00 left to spend today");
    expect(screen.queryByText(/Last day of this period/)).not.toBeInTheDocument();
    expect(screen.queryByText("1 day left")).not.toBeInTheDocument();
  });

  it("shows the overshoot when only today is over", async () => {
    fetchStreak.mockResolvedValue(
      streak({ today: { spent: 55, budget: 40, remaining: -15, within: false } })
    );
    render(<StreakCard />);
    expect(await screen.findByText("$15.00 over today's budget")).toBeInTheDocument();
  });
});

describe("past the period's budget", () => {
  const overspent = streak({
    overspentBy: 350,
    today: { spent: 0, budget: 0, remaining: 0, within: true },
  });

  it("says how far past, instead of a calm $0.00 left", async () => {
    fetchStreak.mockResolvedValue(overspent);
    render(<StreakCard />);

    expect(await screen.findByText("$350.00 past this period's budget")).toBeInTheDocument();
    // The misleading line this replaced.
    expect(screen.queryByText(/left to spend today/)).not.toBeInTheDocument();
  });

  it("explains that there is no daily budget and when it resets", async () => {
    fetchStreak.mockResolvedValue(overspent);
    render(<StreakCard />);

    const warning = await screen.findByText(/no\s+daily budget left/);
    expect(warning).toHaveTextContent("29 Dec");
    expect(warning).toHaveTextContent("106 days away");
    expect(warning).toHaveTextContent("Logging new income brings it back");
  });

  it("still counts a no-spend day as on track", async () => {
    // Being over the period budget is a warning, not a verdict on today.
    fetchStreak.mockResolvedValue(overspent);
    render(<StreakCard />);
    expect(await screen.findByText("5")).toBeInTheDocument();
  });

  it("drops the per-day caption, which would read as $0.00/day", async () => {
    fetchStreak.mockResolvedValue(overspent);
    render(<StreakCard />);
    await screen.findByText(/past this period's budget/);
    expect(screen.queryByText(/\/day for the/)).not.toBeInTheDocument();
  });
});

describe("restores", () => {
  it("draws one shield per restore for a short period", async () => {
    fetchStreak.mockResolvedValue(
      streak({
        savesLeftThisPeriod: 1,
        period: { ...streak().period, days: 15, savesTotal: 2 },
      })
    );
    render(<StreakCard />);
    expect(await screen.findByLabelText("1 of 2 restores left")).toBeInTheDocument();
    expect(screen.queryByText("/ 2")).not.toBeInTheDocument();
  });

  it("falls back to a count when a long period has too many to draw", async () => {
    fetchStreak.mockResolvedValue(streak());
    render(<StreakCard />);
    expect(await screen.findByLabelText("15 of 15 restores left")).toBeInTheDocument();
    expect(screen.getByText("/ 15")).toBeInTheDocument();
  });
});

// ADR 0001: the same words for the same gap as Home, Tracker and Plan, plus
// one line of the card's own that only a lapsed window has days to explain.
describe("no period running", () => {
  const IN_BETWEEN = /Days in between aren't counted for or against you/;
  const noWindow = (periodStatus) =>
    streak({ periodStatus, period: null, hasIncome: false, currentStreak: 0 });

  it("days mode, lapsed: says the last period ended and offers the next one", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    fetchStreak.mockResolvedValue(noWindow("lapsed"));
    render(<StreakCard />);

    expect(await screen.findByText("Your Last Budget Period Has Ended")).toBeInTheDocument();
    expect(screen.getByText(IN_BETWEEN)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start Next Period" }));
    // Settings, not the ledger: there is no window to log income into.
    expect(navigate).toHaveBeenCalledWith("/more", { state: { open: "period" } });
  });

  it("days mode, none: asks for a first period, with no days in between to explain", async () => {
    fetchStreak.mockResolvedValue(noWindow("none"));
    render(<StreakCard />);

    expect(await screen.findByText("No Budget Period Running Yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Period" })).toBeInTheDocument();
    expect(screen.queryByText(IN_BETWEEN)).not.toBeInTheDocument();
    expect(screen.queryByText(/next period/i)).not.toBeInTheDocument();
  });

  it("term mode, lapsed: names the term and keeps the in-between line", async () => {
    Object.assign(budgetPeriod, { mode: "term", noun: "month" });
    fetchStreak.mockResolvedValue(noWindow("lapsed"));
    render(<StreakCard />);

    expect(await screen.findByText("Your Allowance Term Has Ended")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up Next Term" })).toBeInTheDocument();
    expect(screen.getByText(IN_BETWEEN)).toBeInTheDocument();
  });

  it("term mode, none: asks for a first term without the in-between line", async () => {
    Object.assign(budgetPeriod, { mode: "term", noun: "month" });
    fetchStreak.mockResolvedValue(noWindow("none"));
    render(<StreakCard />);

    expect(await screen.findByText("No Allowance Term Set Up Yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Term" })).toBeInTheDocument();
    expect(screen.queryByText(IN_BETWEEN)).not.toBeInTheDocument();
  });

  it("waits for the mode before naming the window, so a term never reads as a period", async () => {
    Object.assign(budgetPeriod, { mode: "month", noun: "month", loading: true });
    fetchStreak.mockResolvedValue(noWindow("lapsed"));
    render(<StreakCard />);

    await waitFor(() => expect(fetchStreak).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/Has Ended|Set Up Yet|Running Yet/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("active: shows the streak, not a prompt", async () => {
    fetchStreak.mockResolvedValue(streak());
    render(<StreakCard />);

    expect(await screen.findByText("$30.00 left to spend today")).toBeInTheDocument();
    expect(screen.queryByText(IN_BETWEEN)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Set Up|Start Next/ })).not.toBeInTheDocument();
  });

  it("asks for income when a period is running but empty", async () => {
    fetchStreak.mockResolvedValue(streak({ hasIncome: false }));
    render(<StreakCard />);

    expect(await screen.findByText("Start a Spending Streak")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Income" })).toBeInTheDocument();
  });
});

describe("restore confirmation", () => {
  const openSheet = async (restore, over = {}) => {
    const user = (await import("@testing-library/user-event")).default.setup();
    fetchStreak.mockResolvedValue(streak({ restore, ...over }));
    render(<StreakCard />);
    await user.click(await screen.findByRole("button", { name: /Restore/ }));
    await screen.findByRole("dialog");
  };
  const sentence = () => screen.getByRole("dialog").querySelector("p");
  const offer = (over) => ({
    date: "2026-09-12", savesLeft: 3, savesTotal: 15, fromPeriod: null, streakAfter: 9, ...over,
  });
  const ended = { start: "2026-08-02", end: "2026-09-05" };

  // ADR 0041's wording, whole.
  it.each([
    [
      "several restores left",
      {},
      "Restoring 12 Sep uses 1 of 3 restores left and brings your streak back to 9 days.",
      "1 of 3 restores left",
    ],
    [
      "one restore left, a streak of 1 day",
      { savesLeft: 1, streakAfter: 1 },
      "Restoring 12 Sep uses your last restore and brings your streak back to 1 day.",
      "your last restore",
    ],
    [
      "the grace day",
      { date: "2026-09-05", savesLeft: 2, fromPeriod: ended, streakAfter: 12 },
      "Restoring 5 Sep uses 1 of 2 restores left from 2 Aug – 5 Sep, and brings your streak back to 12 days.",
      "1 of 2 restores left",
    ],
    [
      "the grace day with one left",
      { date: "2026-09-05", savesLeft: 1, fromPeriod: ended, streakAfter: 12 },
      "Restoring 5 Sep uses your last restore from 2 Aug – 5 Sep, and brings your streak back to 12 days.",
      "your last restore",
    ],
  ])("says what it costs: %s", async (_, over, text, bold) => {
    await openSheet(offer(over), { savesLeftThisPeriod: 3 });
    expect(sentence().textContent).toBe(text);
    expect(sentence().querySelector("strong").textContent).toBe(bold);
  });
});

describe("explaining where the streak stops", () => {
  it("says a past period's days can't be restored, with this period's shields full", async () => {
    fetchStreak.mockResolvedValue(
      streak({
        savesLeftThisPeriod: 4,
        restore: null,
        breakDay: {
          date: "2026-08-31",
          period: { start: "2026-08-02", end: "2026-09-05" },
          inActivePeriod: false,
        },
      })
    );
    render(<StreakCard />);
    expect(
      await screen.findByText(
        "Your streak stops at 31 Aug, in 2 Aug – 5 Sep, too far back to restore."
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument();
  });

  it("explains the grace day, and the popup names the ended period", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    const ended = { start: "2026-08-02", end: "2026-09-05" };
    fetchStreak.mockResolvedValue(
      streak({
        savesLeftThisPeriod: 4,
        restore: { date: "2026-09-05", savesLeft: 2, savesTotal: 4, fromPeriod: ended, streakAfter: 12 },
        breakDay: { date: "2026-09-05", period: ended, inActivePeriod: false },
      })
    );
    render(<StreakCard />);
    expect(
      await screen.findByText(
        "5 Sep was the last day of 2 Aug – 5 Sep. You can restore it today only, with that period's restores."
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Restore/ }));
    expect((await screen.findByRole("dialog")).querySelector("p").textContent).toBe(
      "Restoring 5 Sep uses 1 of 2 restores left from 2 Aug – 5 Sep, and brings your streak back to 12 days."
    );
  });

  it("says nothing extra when the break can be restored", async () => {
    fetchStreak.mockResolvedValue(
      streak({
        restore: { date: "2026-09-12", savesLeft: 3, savesTotal: 15, fromPeriod: null, streakAfter: 9 },
        breakDay: {
          date: "2026-09-12",
          period: { start: "2026-08-01", end: "2026-12-29" },
          inActivePeriod: true,
        },
      })
    );
    render(<StreakCard />);
    await screen.findByRole("button", { name: /Restore/ });
    expect(screen.queryByText(/Your streak stops at/)).not.toBeInTheDocument();
  });

  it("says this period's restores are used up", async () => {
    fetchStreak.mockResolvedValue(
      streak({
        savesLeftThisPeriod: 0,
        breakDay: {
          date: "2026-09-12",
          period: { start: "2026-08-01", end: "2026-12-29" },
          inActivePeriod: true,
        },
      })
    );
    render(<StreakCard />);
    expect(
      await screen.findByText("Your streak stops at 12 Sep. This period's restores are used up.")
    ).toBeInTheDocument();
  });
});

// The streak goes up overnight, so the first look of the day is when there's
// news. The card shows yesterday's figure, then rolls to today's — and names a
// milestone or a new best when one was crossed.
describe("a rise since yesterday", () => {
  const seenYesterday = (record) =>
    localStorage.setItem(
      "bnm_streak_seen",
      JSON.stringify({ user: null, day: "2026-09-14", ...record })
    );

  it("rolls from yesterday's count to today's", async () => {
    seenYesterday({ streak: 4, best: 20 });
    fetchStreak.mockResolvedValue(streak({ currentStreak: 5 }));
    render(<StreakCard />);

    expect(await screen.findByText("4")).toBeInTheDocument();
    expect(await screen.findByText("5", {}, { timeout: 2000 })).toBeInTheDocument();
  });

  it("names the badge a rise earns", async () => {
    seenYesterday({ streak: 9, best: 20 });
    fetchStreak.mockResolvedValue(streak({ currentStreak: 10 }));
    render(<StreakCard />);

    expect(await screen.findByText("New badge: Silver", {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Silver badge/ })).toBeInTheDocument();
  });

  it("calls out a new best instead of restating the old one", async () => {
    seenYesterday({ streak: 20, best: 20 });
    fetchStreak.mockResolvedValue(streak({ currentStreak: 21, longestStreak: 21 }));
    render(<StreakCard />);

    expect(await screen.findByText("New best", {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.queryByText("Best 21")).not.toBeInTheDocument();
  });

  it("stays quiet the first time it sees a streak", async () => {
    fetchStreak.mockResolvedValue(streak({ currentStreak: 7 }));
    render(<StreakCard />);

    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(screen.getByText("days on budget")).toBeInTheDocument();
    expect(screen.getByText("Best 20")).toBeInTheDocument();
  });
});

// A badge every five days: the header shows the one held and the days to the
// next, and the badge opens the whole ladder.
describe("streak badges", () => {
  it("shows the badge held and how far the next one is", async () => {
    fetchStreak.mockResolvedValue(streak({ currentStreak: 12, longestStreak: 20 }));
    render(<StreakCard />);

    expect(await screen.findByRole("button", { name: /^Silver badge/ })).toBeInTheDocument();
    expect(screen.getByText("Gold in 3")).toBeInTheDocument();
  });

  it("points at the first badge before there is one", async () => {
    fetchStreak.mockResolvedValue(streak({ currentStreak: 2, longestStreak: 2 }));
    render(<StreakCard />);

    expect(await screen.findByRole("button", { name: "See the streak badges" })).toBeInTheDocument();
    expect(screen.getByText("Bronze in 3")).toBeInTheDocument();
  });

  it("lays out the ladder: held, earned before, and next", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    // Holding Bronze now, but the best streak once reached Gold.
    fetchStreak.mockResolvedValue(streak({ currentStreak: 7, longestStreak: 17 }));
    render(<StreakCard />);
    await user.click(await screen.findByRole("button", { name: /^Bronze badge/ }));

    const rows = screen.getAllByRole("listitem");
    const row = (name) => rows.find((li) => li.textContent.startsWith(name));
    expect(row("Bronze")).toHaveTextContent("Current");
    expect(row("Silver")).toHaveTextContent("Earned");
    expect(row("Gold")).toHaveTextContent("Earned");
    expect(row("Platinum")).not.toHaveTextContent(/Earned|Current|to go/);
  });
});

// Ticket 43: a failed load is not "no income yet".
describe("when the streak did not load", () => {
  it.each([
    ["the request failed", 500],
    ["the request was rate limited", 429],
  ])("says so and offers a retry, not the income prompt, when %s", async (_, status) => {
    const user = (await import("@testing-library/user-event")).default.setup();
    fetchStreak.mockRejectedValueOnce({ response: { status } });
    fetchStreak.mockResolvedValueOnce(streak());
    render(<StreakCard />);

    expect(await screen.findByText("Couldn't Load Your Streak")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Income" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try Again" }));
    expect(await screen.findByText("days on budget")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't Load Your Streak")).not.toBeInTheDocument();
  });

  it.each([
    [500, "Check your connection and try again."],
    [429, "The server is busy. Try again in a moment."],
  ])("on a %i the body reads: %s", async (status, body) => {
    fetchStreak.mockRejectedValueOnce({ response: { status } });
    render(<StreakCard />);
    expect(await screen.findByText(body)).toBeInTheDocument();
  });

  it("still asks for income when none is logged", async () => {
    fetchStreak.mockResolvedValue(streak({ hasIncome: false }));
    render(<StreakCard />);
    expect(await screen.findByRole("button", { name: "Add Income" })).toBeInTheDocument();
  });

  it("shows neither while the streak is still loading", () => {
    fetchStreak.mockReturnValue(new Promise(() => {}));
    render(<StreakCard />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("when the budget period failed to load", () => {
  it("dates an ended window by its days, not as a month", async () => {
    Object.assign(budgetPeriod, { mode: "month", noun: "period", unknown: true, failed: true });
    fetchStreak.mockResolvedValue(
      streak({
        breakDay: {
          date: "2026-08-10",
          inActivePeriod: false,
          period: { start: "2026-08-01", end: "2026-08-15" },
        },
      })
    );
    render(<StreakCard />);
    expect(await screen.findByText(/Your streak stops at/)).toHaveTextContent("1 – 15 Aug");
    Object.assign(budgetPeriod, { unknown: false, failed: false });
  });
});

// The card shows the streak: the count, the best and next badge on one line,
// and the restores (UI review #3, #5).
describe("the card in each state", () => {
  const show = async (over) => {
    fetchStreak.mockResolvedValue(streak(over));
    render(<StreakCard />);
    await screen.findByText(/days? on budget/);
  };
  const bestLine = () => screen.getByText(/^Best \d+$/).parentElement;
  const restoresRow = () => screen.getByLabelText(/restores left$/).parentElement;
  const restore = { date: "2026-09-12", savesLeft: 3, savesTotal: 3, fromPeriod: null, streakAfter: 9 };
  const three = { ...streak().period, savesTotal: 3 };

  it("no streak yet", async () => {
    await show({ currentStreak: 0, longestStreak: 0, savesLeftThisPeriod: 3, period: three });
    expect(bestLine().textContent).toBe("Best 0 · Bronze in 5");
    expect(restoresRow().textContent).toBe("3 restores left");
    expect(screen.queryByRole("button", { name: "Restore" })).not.toBeInTheDocument();
  });

  it("a streak with restores left, one of them", async () => {
    await show({ currentStreak: 8, longestStreak: 26, savesLeftThisPeriod: 1, period: three });
    expect(bestLine().textContent).toBe("Best 26 · Silver in 2");
    expect(restoresRow().textContent).toBe("1 restore left");
    expect(screen.getByLabelText("1 of 3 restores left")).toBeInTheDocument();
  });

  it("no restores left", async () => {
    await show({ savesLeftThisPeriod: 0, period: three });
    expect(restoresRow().textContent).toBe("0 restores left");
    expect(screen.getByLabelText("0 of 3 restores left")).toBeInTheDocument();
  });

  it("a day to repair offers Restore", async () => {
    await show({ savesLeftThisPeriod: 3, period: three, restore });
    expect(restoresRow().textContent).toBe("3 restores left");
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
  });

  it("a best that equals the current streak", async () => {
    await show({ currentStreak: 9, longestStreak: 9 });
    expect(bestLine().textContent).toBe("Best 9 · Silver in 1");
  });
});

// Ticket 59: the app starts the streak request before the card mounts.
describe("a streak requested before the card mounted", () => {
  it("uses that answer instead of asking again", async () => {
    takeEarly.mockImplementation((name) => (name === "streak" ? Promise.resolve(streak()) : null));
    render(<StreakCard />);
    expect(await screen.findByText("days on budget")).toBeInTheDocument();
    expect(fetchStreak).not.toHaveBeenCalled();
  });

  it.each([
    [500, "Check your connection and try again."],
    [429, "The server is busy. Try again in a moment."],
  ])("reads a %i from it as it would from its own request", async (status, body) => {
    const user = (await import("@testing-library/user-event")).default.setup();
    takeEarly.mockImplementationOnce(() => Promise.reject({ response: { status } }));
    fetchStreak.mockResolvedValue(streak());
    render(<StreakCard />);
    expect(await screen.findByText(body)).toBeInTheDocument();
    // Try Again is a fresh request, not the spent early one.
    await user.click(screen.getByRole("button", { name: "Try Again" }));
    expect(await screen.findByText("days on budget")).toBeInTheDocument();
    expect(fetchStreak).toHaveBeenCalledTimes(1);
  });
});

// Ticket 94: the placeholder was about 136px shorter than the card, so Recent
// jumped when the card drew after the rest of Home had.
describe("space held while loading", () => {
  // What gives a part its height and place; colour and alignment don't.
  const SIZING = /^(m[tb]-|p[ty]-|gap-1$|h-|w-\[50px\]|leading-|border-t$|text-(overline|\[\d))/;
  const parts = () =>
    [...document.querySelectorAll("[data-line]")].map(
      (el) =>
        `${el.dataset.line}: ${(el.getAttribute("class") ?? "").split(/\s+/).filter((c) => SIZING.test(c)).sort().join(" ")}`
    );
  const week = ["09", "10", "11", "12", "13", "14"].map((d) => ({ date: `2026-09-${d}`, status: "win" }));

  const CARD = [
    "badge", "count", "caption", "today", "meter", "remaining",
    ...Array(7).fill(["cell", "weekday"]).flat(),
    "restores", "restores-left",
  ];
  const loaded = async (extra) => {
    fetchStreak.mockResolvedValue(
      streak({ last7: [...week, { date: "2026-09-15", status: "today", within: true }], ...extra })
    );
    render(<StreakCard />);
    await screen.findByText("days on budget");
    return parts();
  };

  // Most days offer no restore, so the space held is the card without the
  // Restore button's row (the code review of run 5 found it 24px too tall).
  it("holds each part of the card at the size it will be", async () => {
    fetchStreak.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<StreakCard />);
    const held = parts();
    unmount();

    expect(held).toEqual(await loaded());
    expect(held.map((p) => p.split(":")[0])).toEqual(CARD);
  });

  it("a day to restore adds only the Restore button's row", async () => {
    const names = (await loaded({ restore: { date: "2026-09-13" } })).map((p) => p.split(":")[0]);
    expect(names).toEqual([...CARD, "restore-row"]);
  });
});

// Ticket 105: at 320px "Best · Bronze in" wraps under the badge and count, so
// the space held needs that line too, free to wrap where the card's does.
describe("space held for the best line", () => {
  const SIZING = /^(flex|flex-wrap|items-|justify-|gap-|ml-auto|max-w-|text-meta|min-w-0|flex-1)/;
  const sizing = (el) =>
    el.className.split(/\s+/).filter((c) => SIZING.test(c)).sort().join(" ");
  // The line, the row it wraps in, and the block it wraps beneath.
  const header = () => {
    const best = document.querySelector("[data-best]");
    return best && [sizing(best.parentElement), sizing(best.previousElementSibling), sizing(best)];
  };

  it("is laid out as the card's, so it wraps at the same widths", async () => {
    fetchStreak.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<StreakCard />);
    const held = header();
    const best = document.querySelector("[data-best]");
    expect(held).not.toBeNull();
    // Sized by words as long as an ordinary day's, which nobody sees or hears.
    expect(best).toHaveAttribute("aria-hidden", "true");
    expect(best.textContent).toBe("Best 58 · Bronze in 4");
    expect(best.firstElementChild.firstElementChild).toHaveClass("invisible");
    unmount();

    fetchStreak.mockResolvedValue(streak());
    render(<StreakCard />);
    await screen.findByText("days on budget");
    expect(held).toEqual(header());
  });
});

// The count is held back until it rolls, and "Best" has to be held with it: a
// card reading "4 days · Best 5" announces the record before it happens.
describe("the best figure on the first visit of a day", () => {
  const visit = async (seen, over) => {
    vi.useFakeTimers();
    localStorage.setItem("bnm_streak_seen", JSON.stringify({ user: null, day: "2026-09-14", ...seen }));
    fetchStreak.mockResolvedValue(streak(over));
    const view = render(<StreakCard />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    const line = () => view.container.querySelector("[data-best]").textContent;
    const count = () => view.container.querySelector("[data-line=count]").textContent;
    const roll = () => act(() => vi.advanceTimersByTimeAsync(450));
    return { line, count, roll };
  };
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it("holds yesterday's best until the roll on a new-record day", async () => {
    const card = await visit({ streak: 4, best: 4 }, { currentStreak: 5, longestStreak: 5 });
    expect(card.count()).toContain("4");
    expect(card.line()).toBe("Best 4 · Bronze in 1");
    await card.roll();
    expect(card.line()).toBe("New best · Silver in 5");
  });

  it("shows the server's best throughout when the day sets no record", async () => {
    const card = await visit({ streak: 4, best: 20 }, { currentStreak: 5, longestStreak: 20 });
    expect(card.line()).toBe("Best 20 · Bronze in 1");
    await card.roll();
    expect(card.line()).toBe("Best 20 · Silver in 5");
  });

  // 1 is a record too, though not one worth announcing.
  it("holds a best of 0 on the first streak ever", async () => {
    const card = await visit({ streak: 0, best: 0 }, { currentStreak: 1, longestStreak: 1 });
    expect(card.line()).toBe("Best 0 · Bronze in 5");
    await card.roll();
    expect(card.line()).toBe("Best 1 · Bronze in 4");
  });

  it("doesn't hold back a record that was set and broken between visits", async () => {
    const card = await visit({ streak: 2, best: 10 }, { currentStreak: 5, longestStreak: 15 });
    expect(card.line()).toBe("Best 15 · Bronze in 3");
  });
});
