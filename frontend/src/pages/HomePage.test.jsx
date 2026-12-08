// The hero's pace bar. Two labels track moving points on the bar and a third
// links away, which is a lot of derived positioning for something with no test
// behind it — a component referenced but never defined shipped here once,
// because `vite build` doesn't check identifiers and nothing rendered this page.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-08-12",
}));

const fetchHomeStats = vi.fn();
const fetchTransactions = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchHomeStats: (...a) => fetchHomeStats(...a),
  fetchTransactions: (...a) => fetchTransactions(...a),
}));

const takeEarly = vi.fn();
vi.mock("@/lib/earlyLoad", () => ({ takeEarly: (...a) => takeEarly(...a) }));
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

// Home reads the account only for the greeting while its stats have failed.
let mockAuthUser = { username: "shaun", newUser: false };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mockAuthUser }) }));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useCategories", () => ({
  useCategories: () => ({ getCategory: () => ({ color: "#666", icon: () => null }) }),
}));
// Overridden per-test where the absence of a period is the subject.
let mockPeriod = { current: null, noun: "month", status: "active", term: null };
vi.mock("@/hooks/useBudgetPeriod", () => ({
  useBudgetPeriod: () => mockPeriod,
}));
// The streak card fetches on its own, so it's stubbed — but it has to keep
// saying the thing it really says when no period is running, or the test that
// this page doesn't repeat itself would pass without proving anything.
vi.mock("@/components/StreakCard", () => ({
  default: () => <div>No budget period running</div>,
}));
let mockRules = [];
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: mockRules }) }));
vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value) => value }));

// jsdom has no layout and drops clamp()/cqw sizes, so what's pinned is what a
// figure's size is asked for.
vi.mock("@/lib/fit", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    fitBesideCss: vi.fn(real.fitBesideCss),
    fitScaledCss: vi.fn(real.fitScaledCss),
  };
});
let mockScale = 1;
vi.mock("@/hooks/useTextScale", () => ({ useTextScale: () => mockScale }));

import HomePage from "@/pages/HomePage";
import * as fit from "@/lib/fit";

// $1,240 in, $300 reserved => $940 to spend. $287.40 out on day 12 of 31.
const stats = {
  username: "shaunteo",
  // A returning user with entries this period. The API says which a user is
  // (ADR 0002); an empty account below sets `newUser: true`, as it would.
  newUser: false,
  emptyThisPeriod: false,
  leftToSpend: 652.6,
  periodIncome: 1240,
  periodExpenses: 287.4,
  periodSavings: 300,
  // No `percentageSaved`: the page deliberately doesn't read it. The tile is
  // derived from the pace bar instead — see "the unspent tile" below.
  period: { start: "2026-08-01", end: "2026-08-31", days: 31, daysLeft: 20 },
};

// One logged entry, because the figures above only exist if something was
// logged — an empty ledger puts the page into its "nothing logged yet" state,
// where there is no pace bar to test.
const entry = {
  _id: "t1",
  date: "2026-08-11T00:00:00.000Z",
  type: "expense",
  amount: 4.5,
  category: "F & B",
  description: "Chicken rice",
};

const show = async (overrides = {}, transactions = [entry]) => {
  fetchHomeStats.mockResolvedValue({ ...stats, ...overrides });
  fetchTransactions.mockResolvedValue(transactions);
  render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>
  );
  await screen.findByText(/Welcome back/);
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuthUser = { username: "shaun", newUser: false };
  mockPeriod = { current: null, noun: "month", status: "active", term: null };
  mockRules = [];
});

describe("drilling into detail", () => {
  it("opens the period breakdown on Tracker from the money strip", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await show();
    // The In / Out / Reserved strip summarises the period; tapping it is the
    // way into the page that expands it, rather than hunting for the tab.
    await user.click(
      await screen.findByRole("button", { name: /See the full breakdown/i })
    );
    expect(navigate).toHaveBeenCalledWith("/tracker");
  });
});

describe("recent entries", () => {
  it("marks one a repeating rule wrote, the same way the ledger does", async () => {
    mockRules = [{ id: "r1", description: "Rent", frequency: "monthly", paused: false }];
    await show({}, [
      { ...entry, _id: "t2", description: "Rent", amount: 800, recurringId: "r1" },
      entry,
    ]);
    expect(await screen.findByText("Monthly")).toBeInTheDocument();
    expect(screen.getAllByText("Monthly")).toHaveLength(1);
  });
});

describe("the pace bar", () => {
  it("renders the page at all", async () => {
    await show();
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
  });

  it("labels each mark with its own percentage", async () => {
    await show();
    // 287.40 of 940 spent; 11 of 31 days elapsed at the start of day 12.
    expect(await screen.findByText("31% spent")).toBeInTheDocument();
    expect(screen.getByText(/35% of the month passed/)).toBeInTheDocument();
  });

  // The tile under the bar used to read the API's `percentageSaved`, which
  // divides by income: (1240 - 287.40) / 1240 = 77%, printed beneath a bar
  // reading 31% spent. Those don't complement, and 100 - 31 = 69 says so. It
  // now comes off the bar, so the two always sum to 100.
  // This used to be read off the "Unspent So Far" tile, which has since gone —
  // it was this bar's own complement restated. The property it guarded is the
  // bar's, so assert it there: 287.40 of the 940 budget is 31%, where dividing
  // by the 1240 income would say 23%.
  it("spends against the budget, not against income", async () => {
    await show();
    expect(await screen.findByText("31% spent")).toBeInTheDocument();
    expect(screen.queryByText("23% spent")).not.toBeInTheDocument();
  });

  it("fills completely once the budget is gone", async () => {
    await show({ periodExpenses: 1100, leftToSpend: -160 });
    expect(await screen.findByText("100% spent")).toBeInTheDocument();
  });

  // The overspent state names the way out, so it has to be tappable: this is
  // the screen where someone most needs the next step, and it used to be prose.
  describe("the overspent state", () => {
    const overspend = () => show({ periodExpenses: 1100, leftToSpend: -160 });

    it("offers both ways back, not just a description of them", async () => {
      await overspend();
      expect(
        await screen.findByRole("button", { name: "Add Income" })
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Lower Target" })).toBeInTheDocument();
    });

    it("sends 'Add Income' to the income sheet", async () => {
      const user = (await import("@testing-library/user-event")).default.setup();
      await overspend();
      await user.click(await screen.findByRole("button", { name: "Add Income" }));
      expect(openAdd).toHaveBeenCalledWith("income");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
    });

    it("sends 'Lower Target' to where the target is set", async () => {
      const user = (await import("@testing-library/user-event")).default.setup();
      await overspend();
      await user.click(await screen.findByRole("button", { name: "Lower Target" }));
      // Not just the screen — the sheet. Naming the row and leaving the reader
      // to find it is the dead end this asks about.
      expect(navigate).toHaveBeenCalledWith("/more", {
        state: { open: "savings" },
      });
    });

    it("shows neither button while the budget still holds", async () => {
      await show();
      expect(await screen.findByText("31% spent")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Add Income" })).not.toBeInTheDocument();
    });
  });

  // The verdict used to read "Ahead of pace" / "Behind pace", which inverted
  // against the bar right below it: fill past the tick is the trouble case, so
  // "ahead" was bad on the bar and good in the label. Under and over can't
  // swap like that. The number is the point as much as the word — the two
  // percentages either side of the bar already say which way this is going,
  // and neither can say by how much.
  it("says how far under even spending you are, in money", async () => {
    // $940 to spend, 11 of 31 days gone, so even spending is $333.55 by now.
    // $287.40 out leaves $46.15 of that unspent.
    await show();
    expect(
      screen.getByRole("button", { name: /\$46\.15 under pace/ })
    ).toBeInTheDocument();
  });

  it("says how far over even spending you are, in money", async () => {
    await show({ periodExpenses: 700, leftToSpend: 240 });
    expect(
      screen.getByRole("button", { name: /\$366\.45 over pace/ })
    ).toBeInTheDocument();
  });

  it("names neither direction when the gap rounds away", async () => {
    // Spending exactly the elapsed share. "$0.00 under pace" would be a worse
    // sentence than the one this replaced.
    await show({ periodExpenses: 333.55, leftToSpend: 606.45 });
    expect(screen.getByRole("button", { name: /On even pace/ })).toBeInTheDocument();
    expect(screen.queryByText(/under pace|over pace/)).not.toBeInTheDocument();
  });

  // The verdict reads the spent figure, so it shares that figure's line rather
  // than sitting three rows below the number it's interpreting. They can share
  // it because the spent label's clamp is told how wide the verdict is and
  // stops short of it — the collision that kept them apart before.
  it("puts the verdict on the same line as the spent figure", async () => {
    await show();
    const spent = await screen.findByText("31% spent");
    const verdict = screen.getByRole("button", { name: /under pace/ });

    // One row holding both, and nothing else — the verdict no longer has a
    // row of its own below the bar.
    const row = verdict.parentElement;
    expect(spent.parentElement).toBe(row);
    expect(row.children).toHaveLength(2);
  });

  // ADR 0035: an amount is never cut. The hero figure used to be one
  // unbreakable line, so when text grew past the screen it ran off both edges.
  // ADR 0022: the hero never wraps (Shaun, 2026-12-04: "shrink the figure
  // instead"); it shrinks to fit its line, down to ADR 0035's 12px.
  it("shrinks the hero figure to its line instead of breaking it", async () => {
    await show();
    const hero = (await screen.findByText(/left to spend this/i)).nextElementSibling;
    expect(hero.className).toMatch(/whitespace-nowrap/);
    expect(hero.className).not.toMatch(/break-words/);
    // (jsdom drops the clamp()/cqw size itself; the real app shows it.)
  });

  // Ticket 118: the hero's size is asked for at whatever size the text is
  // drawn, so at large text it still steps down to its line.
  it("sizes the hero figure to its line at the text's own scale", async () => {
    mockScale = 2;
    await show();
    await screen.findByText(/left to spend this/i);
    mockScale = 1;
    expect(fit.fitScaledCss).toHaveBeenLastCalledWith("$652.60", { max: 46, scale: 2 });
  });

  // The figure steps down as it grows, but at large text its line keeps one
  // height, so what is held while loading is what lands (ticket 94).
  it("holds the hero's line at large text, whatever size the figure lands at", async () => {
    mockScale = 2;
    fetchHomeStats.mockResolvedValue(stats);
    fetchTransactions.mockResolvedValue([entry]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    const held = document.querySelector('[data-line="figure"]').style.minHeight;
    await screen.findByText(/left to spend this/i);
    const shown = document.querySelector('[data-line="figure"]').style.minHeight;
    mockScale = 1;
    expect(held).toBe("95.68px");
    expect(shown).toBe("95.68px");
  });

  // Ticket 124 (ADR 0041): the same at normal text. A $1,000,000,000.00 figure
  // steps down to a 28px size, but its line keeps the full 46px line's height.
  it("holds the hero's line at normal text, whatever size the figure lands at", async () => {
    fetchHomeStats.mockResolvedValue({ ...stats, leftToSpend: 1000000000 });
    fetchTransactions.mockResolvedValue([entry]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    const held = document.querySelector('[data-line="figure"]').style.minHeight;
    await screen.findByText(/left to spend this/i);
    const shown = document.querySelector('[data-line="figure"]').style.minHeight;
    expect(held).toBe("47.84px");
    expect(shown).toBe("47.84px");
  });

  // Ticket 123 (ADR 0041): the held overline takes the room the ordinary one
  // does, unseen, so it wraps where the loaded one wraps. Its words are drawn
  // by CSS from an attribute, so nothing reads them and none can be found.
  it("holds the overline's words unseen while loading", async () => {
    fetchHomeStats.mockResolvedValue(stats);
    fetchTransactions.mockReturnValue(new Promise(() => {}));
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    const held = document.querySelector('[data-line="overline"]');
    expect(held).toHaveAttribute("aria-hidden", "true");
    expect(held.querySelector("[data-hold]")).toHaveAttribute("data-hold", "Left to Spend This Month");
    expect(screen.queryByText(/left to spend this/i)).not.toBeInTheDocument();
  });

  it("holds 'This Period' in a period that isn't a month", async () => {
    mockPeriod = { ...mockPeriod, mode: "days", noun: "period" };
    fetchHomeStats.mockResolvedValue(stats);
    fetchTransactions.mockReturnValue(new Promise(() => {}));
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    const held = document.querySelector('[data-line="overline"] [data-hold]');
    expect(held).toHaveAttribute("data-hold", "Left to Spend This Period");
  });

  it("lets the strip's figures break rather than leave the screen", async () => {
    await show();
    const strip = screen.getByText("Out").nextElementSibling;
    expect(strip.className).not.toMatch(/whitespace-nowrap/);
    expect(strip.className).toMatch(/break-words/);
  });

  // Ticket 109: each figure steps down to fit a full line of the strip at
  // whatever size the text is drawn, rather than break inside the number.
  it("sizes the strip's figures to the strip's line", async () => {
    mockScale = 2;
    await show();
    const strip = screen.getByText("Out").nextElementSibling;
    const shown = strip.textContent;
    mockScale = 1;
    expect(fit.fitBesideCss).toHaveBeenCalledWith(expect.stringMatching(/^\$/), {
      max: 17,
      reserve: 12,
      scale: 2,
    });
    expect(shown).toMatch(/^\$/);
  });

  // Ticket 120: each label sits on a line over or under the bar. A line of a
  // fixed 16px left bigger text printing through the bar, so each line's height
  // is set in its label's own text size.
  it("gives the labels' lines room that grows with their text", async () => {
    await show();
    await screen.findByText("31% spent");
    for (const name of ["spent", "elapsed"]) {
      const line = document.querySelector(`[data-line="${name}"]`);
      expect(line).toHaveClass("text-[12px]", "h-[calc(4em/3)]");
      expect(line).not.toHaveClass("h-4");
    }
  });

  // At a large text size the two labels need more room than the row has. The
  // row's width is what the browser reports; a 288px phone is simulated here by
  // answering for clientWidth, and the text size by how long the words are.
  describe("when the text outgrows the row", () => {
    let widthSpy;
    afterEach(() => widthSpy?.mockRestore());
    const rowIs = (px) => {
      widthSpy = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);
    };

    it("drops the verdict under the spent label instead of printing over it", async () => {
      rowIs(110);
      await show();
      const spent = await screen.findByText("31% spent");
      const verdict = screen.getByRole("button", { name: /under pace/ });
      expect(verdict.parentElement).not.toBe(spent.parentElement);
      expect(verdict.className).not.toMatch(/\babsolute\b/);
    });

    it("gives the elapsed caption the whole line when it is wider than the bar", async () => {
      rowIs(110);
      await show();
      const caption = await screen.findByText(/35% of the month passed/);
      expect(caption.tagName).toBe("P");
      expect(caption.className).not.toMatch(/\babsolute\b/);
    });

    it("keeps both on their marks when the row has room", async () => {
      rowIs(288);
      await show();
      const spent = await screen.findByText("31% spent");
      const verdict = screen.getByRole("button", { name: /under pace/ });
      expect(verdict.parentElement).toBe(spent.parentElement);
      expect(screen.getByText(/35% of the month passed/).tagName).toBe("SPAN");
    });
  });

  it("sends the verdict to the plan page, at its pace card", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await show();
    await user.click(screen.getByRole("button", { name: /under pace/ }));
    expect(navigate).toHaveBeenCalledWith("/plan", { state: { focus: "pace" } });
  });

  it("reports being past the budget rather than a pace, when overspent", async () => {
    await show({ leftToSpend: -86.4, periodExpenses: 1026.4 });
    expect(screen.getByText("100% spent")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /past/ })).toBeInTheDocument();
  });
});

// Days mode with nothing running. Every figure below the greeting depends on
// a period, so there is nothing to show and something to do instead.
describe("with no budget period running", () => {
  const showNoPeriod = async (status = "active") => {
    mockPeriod = { current: null, noun: "month", status };
    fetchHomeStats.mockResolvedValue({ ...stats, period: null });
    fetchTransactions.mockResolvedValue([entry]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    await screen.findByText(/Welcome back/);
  };

  it("names the gap and offers the one thing that closes it", async () => {
    await showNoPeriod();
    expect(screen.getByText("No Budget Period Running Yet")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Set Up a Period" })
    ).toBeInTheDocument();
    // No hero, because there is no budget to put in it.
    expect(screen.queryByText(/% spent/)).not.toBeInTheDocument();
  });

  it("says so differently once a period has been and gone", async () => {
    await showNoPeriod("lapsed");
    expect(
      screen.getByText("Your Last Budget Period Has Ended")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start Next Period" })
    ).toBeInTheDocument();
  });

  // The streak card carries its own "No Budget Period Running" empty state,
  // with its own button. Rendered under this one it asked the same question
  // twice, three lines apart.
  it("doesn't ask twice", async () => {
    await showNoPeriod();
    expect(screen.getAllByText(/No Budget Period Running/)).toHaveLength(1);
  });

  it("sends you to More, where periods are set up", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await showNoPeriod();
    await user.click(screen.getByRole("button", { name: "Set Up a Period" }));
    expect(navigate).toHaveBeenCalledWith("/more", {
      state: { open: "period" },
    });
  });
});

// Every figure on this page is derived from the ledger. With an empty ledger
// they all read zero, which states something false — that you have no money —
// rather than the true thing, which is that nothing has been logged yet.
describe("with nothing logged yet", () => {
  const showEmpty = async () => {
    fetchHomeStats.mockResolvedValue({
      ...stats,
      newUser: true,
      leftToSpend: 0,
      periodIncome: 0,
      periodExpenses: 0,
      periodSavings: 0,
    });
    fetchTransactions.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    await screen.findByText("Nothing Logged Yet");
  };

  it("names the gap instead of showing a page of zeroes", async () => {
    await showEmpty();

    expect(screen.queryByText(/% spent/)).not.toBeInTheDocument();
    expect(screen.queryByText("Recent")).not.toBeInTheDocument();
    expect(screen.queryByText(/Left to Spend/)).not.toBeInTheDocument();
  });

  it("greets a first-time visitor without welcoming them back", async () => {
    await showEmpty();
    expect(screen.getByText("Welcome, shaunteo")).toBeInTheDocument();
  });

  it("opens the sheet on income, which is what has to be logged first", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await showEmpty();

    await user.click(screen.getByRole("button", { name: /Add Your First Entry/ }));
    expect(openAdd).toHaveBeenCalledWith("income");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });

  it("counts the steps in month mode, where there is no window to start", async () => {
    await showEmpty();
    expect(screen.getByText("Set Up in Three Steps")).toBeInTheDocument();
    expect(screen.getByText(/Log the money coming in this month/)).toBeInTheDocument();
  });

  // Setting a budget up is two steps; using it is the third. The first spend
  // is the thing you'll do every day after, so it's the one worth doing once
  // with the list beside you.
  it("ends on the first spend, which opens the sheet on an expense", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await showEmpty();
    await user.click(screen.getByRole("button", { name: /Log your first spend/ }));
    expect(openAdd).toHaveBeenCalledWith("expense");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });

  it("offers to skip savings, the one step that's fine to leave out", async () => {
    await showEmpty();
    expect(screen.getAllByRole("button", { name: "Skip" })).toHaveLength(1);
  });

  // A new account is always in month mode (User.budgetMode defaults to it), and
  // the days and term checklists can't be seen until you've already chosen one
  // — so without this line the other two budget models were undiscoverable to
  // exactly the reader most likely to need them, a student whose allowance
  // arrives once a semester rather than once a month.
  it("says the other budget models exist, which only month mode has to", async () => {
    await showEmpty();
    expect(
      screen.getByText(/Money not monthly\? Budget by a set number of days/)
    ).toBeInTheDocument();
  });

  it("takes you there rather than just naming the screen", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await showEmpty();
    await user.click(screen.getByRole("button", { name: /Change how you budget/ }));
    expect(navigate).toHaveBeenCalledWith("/more", {
      state: { open: "period" },
    });
  });

  it("leaves the hint off the modes that already made the choice", async () => {
    mockPeriod = {
      current: { id: "p", start: "2026-09-01", end: "2026-09-14", days: 14, daysLeft: 9 },
      noun: "period",
      status: "active",
      mode: "days",
      term: null,
    };
    fetchHomeStats.mockResolvedValue({
      ...stats,
      newUser: true,
      leftToSpend: 0,
      periodIncome: 0,
      periodExpenses: 0,
      periodSavings: 0,
    });
    fetchTransactions.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    await screen.findByText("Nothing Logged Yet");
    expect(screen.queryByText(/Money not monthly/)).not.toBeInTheDocument();
  });
});

// Month mode always has a window — the calendar supplies one — so logging
// money really is the first thing to do. Days and term mode don't: you start a
// window yourself, and until you have, income has no span to be divided over.
// This block used to greet every newcomer identically, telling a days-mode
// first-timer to "log the money coming in this period" over a period that did
// not exist, and never mentioning the one step they could not skip.
describe("setting up an account that has no window yet", () => {
  const showNew = async (mode, noun = "period") => {
    mockPeriod = { current: null, noun, status: "none", mode, term: null };
    fetchHomeStats.mockResolvedValue({
      ...stats,
      newUser: true,
      period: null,
      leftToSpend: 0,
      periodIncome: 0,
      periodExpenses: 0,
      periodSavings: 0,
    });
    fetchTransactions.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    await screen.findByText("Set Up in Four Steps");
  };

  it("asks a days-mode first-timer to start a period, not to log income", async () => {
    await showNew("days");
    expect(screen.getByText("No Budget Period Running Yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Period" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Add Your First Entry/ })
    ).not.toBeInTheDocument();
  });

  it("calls it an allowance term in term mode, on every screen's wording", async () => {
    await showNew("term", "month");
    expect(screen.getByText("No Allowance Term Set Up Yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Up a Term" })).toBeInTheDocument();
  });

  it("puts starting the window first and lights it as the step to do", async () => {
    await showNew("days");
    const steps = screen.getAllByText(/^(Start a budget period|Log the money|Set what you want)/);
    expect(steps).toHaveLength(3);
    expect(steps[0].textContent).toMatch(/Start a budget period, and say how long it runs/);
    // Lit means ink; the steps still to come stay quiet. Step one is the live
    // one while the window is missing — it briefly lit step two, which is the
    // one you can't do yet.
    expect(steps[0].className).toMatch(/text-ink-2/);
    expect(steps[1].className).toMatch(/text-ink-3/);
  });

  it("opens the thing each step describes, rather than naming a row to find", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await showNew("days");

    // Step one is the window itself.
    await user.click(screen.getByRole("button", { name: /Start a budget period/ }));
    expect(navigate).toHaveBeenCalledWith("/more", {
      state: { open: "period" },
    });

    // Step two is the ledger, with the income sheet already up.
    await user.click(screen.getByRole("button", { name: /Log the money coming in/ }));
    expect(openAdd).toHaveBeenCalledWith("income");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });

  it("sends the savings step to the window it needs, while there isn't one", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    await showNew("days");
    // A target has nothing to attach to until a period is running, and MorePage
    // refuses to open the sheet — so this step routes to the prerequisite
    // instead of landing the reader on a toast.
    await user.click(screen.getByRole("button", { name: /Set what you want to keep/ }));
    expect(navigate).toHaveBeenCalledWith("/more", {
      state: { open: "period" },
    });
  });

  it("tells a term user the lump sum is logged once, not monthly", async () => {
    await showNew("term", "month");
    expect(
      screen.getByText(/Log the lump sum once — it's split across those months/)
    ).toBeInTheDocument();
  });

  it("lights step two once a window exists, since step one is behind you", async () => {
    mockPeriod = {
      current: { id: "p", start: "2026-09-01", end: "2026-09-14", days: 14, daysLeft: 9 },
      noun: "period",
      status: "active",
      mode: "days",
      term: null,
    };
    fetchHomeStats.mockResolvedValue({
      ...stats,
      newUser: true,
      leftToSpend: 0,
      periodIncome: 0,
      periodExpenses: 0,
      periodSavings: 0,
    });
    fetchTransactions.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    await screen.findByText("Nothing Logged Yet");
    // The window is started, so the offer is to log money — not to start it again.
    expect(
      screen.getByRole("button", { name: /Add Your First Entry/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Set Up a Period" })
    ).not.toBeInTheDocument();
  });
});

// Term mode: the window's money is its slice of a lump sum that arrived in an
// earlier cycle, so `periodIncome` is 0 from month two on. The page used to
// divide by that, which pegged the bar at 0% and the verdict over pace for
// every month but the first.
describe("a funded term cycle", () => {
  const funded = {
    mode: "term",
    leftToSpend: 712.6,
    periodIncome: 0,
    periodFunding: 1000,
    periodExpenses: 287.4,
    periodSavings: 0,
    period: {
      start: "2026-08-01",
      end: "2026-08-31",
      days: 31,
      daysLeft: 20,
      cycle: 2,
      cycles: 6,
    },
  };

  it("draws a real pace bar with no income logged this month", async () => {
    await show(funded);
    // 287.40 of 1000, not of 0.
    expect(await screen.findByText("29% spent")).toBeInTheDocument();
  });

  it("does not put a funded cycle over pace", async () => {
    await show(funded);
    // $1,000 for the cycle, 11 of 31 days gone: even spending is $354.84 and
    // $287.40 is out, so $67.44 of it is still unspent.
    expect(screen.queryByText(/over pace/)).not.toBeInTheDocument();
    expect(screen.getByText("$67.44 under pace")).toBeInTheDocument();
  });

  it("names the strip's first cell for what actually funds the month", async () => {
    await show(funded);
    // "In $0.00" under a hero reading "$1,000 left to spend" gives the headline
    // no visible source; these three now subtract to it exactly.
    expect(screen.getByText("Allowance")).toBeInTheDocument();
    expect(screen.queryByText("In")).not.toBeInTheDocument();
  });

  it("still says In outside term mode", async () => {
    await show();
    expect(screen.getByText("In")).toBeInTheDocument();
    expect(screen.queryByText("Allowance")).not.toBeInTheDocument();
  });

  it("names the whole term's span, not just this cycle's", async () => {
    mockPeriod = {
      ...mockPeriod,
      mode: "term",
      term: { start: "2026-07-01", end: "2026-12-31", months: 6 },
    };
    await show(funded);
    // The cycle's own dates are implied by "this month" plus "Month 2 of 6";
    // the term's appear nowhere else on this screen.
    expect(
      screen.getByText("Allowance · 1 Jul – 31 Dec · Month 2 of 6")
    ).toBeInTheDocument();
  });

  it("adds years when the term crosses one", async () => {
    mockPeriod = {
      ...mockPeriod,
      mode: "term",
      term: { start: "2026-08-15", end: "2027-02-14", months: 6 },
    };
    await show(funded);
    // Two digits, so a term crossing a new year still fits one line at 320px.
    expect(
      screen.getByText("Allowance · 15 Aug 26 – 14 Feb 27 · Month 2 of 6")
    ).toBeInTheDocument();
  });

  it("falls back to the cycle's dates until the term loads", async () => {
    mockPeriod = { ...mockPeriod, mode: "term", term: null };
    await show(funded);
    expect(
      screen.getByText("Allowance · 1 – 31 Aug · Month 2 of 6")
    ).toBeInTheDocument();
  });
});

// ADR 0002: term mode is the exception, its Recent reaches back to the term's
// start. Month and days modes stay scoped to the period.
describe("recent entries in a new term cycle", () => {
  const empty = { mode: "term", emptyThisPeriod: true, periodExpenses: 0 };
  beforeEach(() => {
    mockPeriod = {
      mode: "term",
      noun: "month",
      status: "active",
      loading: false,
      term: { start: "2026-07-01", end: "2026-12-31", months: 6 },
      current: { start: "2026-08-01", end: "2026-08-31", days: 31, daysLeft: 31, cycle: 2, cycles: 6 },
    };
  });

  it("lists the term's latest entries instead of the empty line", async () => {
    await show(empty, [{ ...entry, date: "2026-07-31T00:00:00.000Z" }]);
    expect(fetchTransactions).toHaveBeenLastCalledWith({ start: "2026-07-01", end: "2026-08-31" });
    expect(await screen.findByText("Chicken rice")).toBeInTheDocument();
    expect(screen.queryByText("Nothing logged this cycle yet.")).not.toBeInTheDocument();
  });

  it("still says the cycle is empty when the term has nothing to list", async () => {
    await show(empty, []);
    expect(await screen.findByText("Nothing logged this cycle yet.")).toBeInTheDocument();
  });
});

// Home carried two tiles here. They shared neither unit nor window — an
// all-time dollar total beside this month's percentage — and each turned out to
// restate something already on screen: the percentage was the pace bar's own
// complement, and the allowance pair that briefly replaced it repeated the
// window line's cycle counter and the tracker's allowance card.
describe("no summary tiles", () => {
  it("shows none of them, in any mode", async () => {
    await show();
    for (const label of [
      "Total Saved",
      "Unspent So Far",
      "Allowance Left",
      "Months Left",
    ]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("shows none of them in allowance mode either", async () => {
    mockPeriod = {
      ...mockPeriod,
      mode: "term",
      term: { start: "2026-07-01", end: "2026-12-31", months: 6, income: 6985.33, spent: 2005.84, left: 4979.49 },
    };
    await show({
      mode: "term",
      periodIncome: 0,
      periodFunding: 1000,
      period: { start: "2026-08-01", end: "2026-08-31", days: 31, daysLeft: 20, cycle: 2, cycles: 6 },
    });
    expect(screen.queryByText("Allowance Left")).not.toBeInTheDocument();
    // The window line still carries where the allowance stands.
    expect(screen.getByText(/Month 2 of 6/)).toBeInTheDocument();
  });

  // ADR 0035: the name and the date-and-category line wrap to two lines, and a
  // huge amount drops to its own line rather than squeezing them (ticket 24).
  // jsdom has no layout, so this pins the classes; the 320px measurement is in
  // the ticket report.
  it("a Recent row wraps its text to two lines and lets a huge amount drop to its own line", async () => {
    await show({}, [
      { ...entry, _id: "big", description: "Allowance", amount: 1000000000, category: "Allowance", type: "income" },
    ]);
    const button = screen.getByText("Allowance", { selector: "span.line-clamp-2" }).closest("button");
    expect(button).toHaveClass("flex-wrap");
    const line = screen.getByText(/ · Allowance$/);
    expect(line).toHaveClass("line-clamp-2");
    expect(line).toHaveClass("break-words");
    expect(line).not.toHaveClass("truncate");
    expect(line).not.toHaveClass("block");
    expect(screen.getByText("+$1,000,000,000.00")).toHaveClass("ml-auto");
    expect(button.querySelector("span.min-w-\\[5rem\\]")).not.toBeNull();
  });

  // Ticket 100: the amount steps down or moves whole, never breaks mid-number.
  it("gives a Recent amount a width to be measured against", async () => {
    await show({}, [{ ...entry, _id: "big", amount: 1000000000 }]);
    expect(screen.getByText("−$1,000,000,000.00").closest("button")).toHaveStyle({
      containerType: "inline-size",
    });
  });

  it("ends on the streak card and what you just spent", async () => {
    await show();
    expect(screen.getByText("Recent")).toBeInTheDocument();
  });
});

// The greeting says what day it is and the overline says what the figure is;
// neither says which span it covers, and "this month" is only true of one of
// the three modes.
describe("naming the window", () => {
  // The date line already names the month and how much of it is left.
  it("adds no line for a calendar month", async () => {
    await show();
    expect(screen.queryByText("Monthly · 1 – 31 Aug")).not.toBeInTheDocument();
  });

  it("gives a custom period its length", async () => {
    mockPeriod = { ...mockPeriod, mode: "days", noun: "period" };
    await show({
      mode: "days",
      period: { start: "2026-08-01", end: "2026-08-15", days: 15, daysLeft: 4 },
    });
    expect(screen.getByText("15-Day Period · 1 – 15 Aug")).toBeInTheDocument();
  });

  it("spells out both months when the window straddles one", async () => {
    mockPeriod = { ...mockPeriod, mode: "days", noun: "period" };
    await show({
      mode: "days",
      period: { start: "2026-08-25", end: "2026-09-07", days: 14, daysLeft: 3 },
    });
    expect(screen.getByText("14-Day Period · 25 Aug – 7 Sep")).toBeInTheDocument();
  });

  it("says nothing when no period is running", async () => {
    mockPeriod = { current: null, noun: "month", status: "none" };
    await show({ period: null });
    expect(screen.queryByText(/Monthly ·/)).not.toBeInTheDocument();
  });
});

// Guided setup. What's done is read off the account — income in the window, a
// spend, a target — so a step done the long way round still ticks. What the
// tour provider holds is only what the figures can't say: that this account
// began setup here, a $0 target, a skipped step, a dismissed list.
describe("guided setup", () => {
  const fakeTour = ({ marks = [], ...overrides } = {}) => {
    const saved = new Set(marks);
    return {
      available: true,
      off: false,
      running: null,
      isDone: () => false,
      has: (id) => saved.has(id),
      mark: vi.fn(),
      request: vi.fn(),
      release: vi.fn(),
      start: vi.fn(),
      replay: vi.fn(),
      setOff: vi.fn(),
      registerQuest: () => () => {},
      ...overrides,
    };
  };

  const income = {
    _id: "t0",
    date: "2026-08-01T00:00:00.000Z",
    type: "income",
    amount: 1240,
    category: "Allowance",
    description: "Allowance",
  };

  const showWith = async (tour, overrides = {}, transactions = [entry, income]) => {
    const { TourContext } = await import("@/tour/TourProvider");
    fetchHomeStats.mockResolvedValue({ ...stats, periodSavings: 0, ...overrides });
    fetchTransactions.mockResolvedValue(transactions);
    render(
      <TourContext.Provider value={tour}>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </TourContext.Provider>
    );
    await screen.findByText(/Welcome/);
  };

  it("stays on Home after the first entries, for an account that began it here", async () => {
    await showWith(fakeTour({ marks: ["setup.begun"] }));
    expect(screen.getByText("Set Up in Three Steps")).toBeInTheDocument();
    // Income is in and a spend is logged; only the target is left.
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(screen.getAllByText(/— done/)).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: /Set what you want to keep/ })
    ).toBeInTheDocument();
  });

  it("isn't handed to an account that was already in use", async () => {
    await showWith(fakeTour());
    expect(screen.queryByText(/Set Up in/)).not.toBeInTheDocument();
  });

  it("goes for good once dismissed or finished", async () => {
    await showWith(fakeTour({ marks: ["setup.begun", "setup.done"] }));
    expect(screen.queryByText(/Set Up in/)).not.toBeInTheDocument();
  });

  // $0 is a real answer, and the figures read the same as never having set
  // one. The mark is what tells them apart. No spend yet, so the list is still
  // up to be read.
  it("counts a $0 target once one has been saved", async () => {
    await showWith(fakeTour({ marks: ["setup.begun", "setup.savings"] }), {}, [income]);
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it("counts a target that shows in the figures without any mark", async () => {
    await showWith(fakeTour({ marks: ["setup.begun"] }), { periodSavings: 300 }, [income]);
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  // Ticket 44: finished is finished for life, whether or not anything said so.
  it("goes once every step is done, and saves that it did", async () => {
    const tour = fakeTour({ marks: ["setup.begun"], off: true });
    await showWith(tour, { periodSavings: 300 });
    await waitFor(() => expect(tour.mark).toHaveBeenCalledWith(["setup.complete"]));
    expect(screen.queryByText(/Set Up in/)).not.toBeInTheDocument();
  });

  it("stays gone on that mark, with the steps unticked again", async () => {
    await showWith(fakeTour({ marks: ["setup.begun", "setup.complete"] }));
    expect(screen.queryByText(/Set Up in/)).not.toBeInTheDocument();
  });

  it("opens a step with the guide beside it when tips are on", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    const tour = fakeTour({ marks: ["setup.begun"] });
    await showWith(tour);
    await user.click(screen.getByRole("button", { name: /Set what you want to keep/ }));
    expect(tour.start).toHaveBeenCalledWith("setup.savings", { label: "Move 2 of 3" });
    expect(navigate).toHaveBeenCalledWith("/more", { state: { open: "savings" } });
  });

  // The + button is the lesson, so the guide starts on Home, at the button,
  // rather than skipping past it into the sheet.
  it("starts the first spend at the + button instead of opening the sheet", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    const tour = fakeTour({ marks: ["setup.begun"] });
    await showWith(tour, {}, [income]);
    await user.click(screen.getByRole("button", { name: /Log your first spend/ }));
    expect(tour.start).toHaveBeenCalledWith("setup.expense", { label: "Move 3 of 3" });
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });

  it("opens each step plainly, as before, with tips off", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    const tour = fakeTour({ marks: ["setup.begun"], off: true });
    await showWith(tour, {}, [income]);
    await user.click(screen.getByRole("button", { name: /Log your first spend/ }));
    expect(tour.start).not.toHaveBeenCalled();
    expect(openAdd).toHaveBeenCalledWith("expense");
    expect(navigate).not.toHaveBeenCalledWith("/transactions", expect.anything());
  });

  it("saves skipping savings, and hiding the list", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    const tour = fakeTour({ marks: ["setup.begun"] });
    await showWith(tour);
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(tour.mark).toHaveBeenCalledWith(["setup.savings-skipped"]);
    await user.click(screen.getByRole("button", { name: "Hide setup" }));
    expect(tour.mark).toHaveBeenCalledWith(["setup.done"]);
  });

  it("welcomes an empty account that hasn't begun, and nobody else", async () => {
    const fresh = fakeTour();
    fetchHomeStats.mockResolvedValue({ ...stats, newUser: true, leftToSpend: 0, periodIncome: 0, periodExpenses: 0, periodSavings: 0 });
    fetchTransactions.mockResolvedValue([]);
    const { TourContext } = await import("@/tour/TourProvider");
    render(
      <TourContext.Provider value={fresh}>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </TourContext.Provider>
    );
    await screen.findByText("Nothing Logged Yet");
    expect(fresh.request).toHaveBeenCalledWith("setup.welcome");
    expect(fresh.request).not.toHaveBeenCalledWith("home");
  });

  // ADR 0002: an empty period is not a new account. The figures and the list
  // are as empty as a new user's on the first day of a period; only the API's
  // answer tells them apart.
  it("never asks for the welcome for a returning user whose period is empty", async () => {
    const returning = fakeTour();
    await showWith(
      returning,
      { emptyThisPeriod: true, leftToSpend: 0, periodIncome: 0, periodExpenses: 0 },
      []
    );
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(screen.getByText("Nothing logged this month yet.")).toBeInTheDocument();
    expect(returning.request).not.toHaveBeenCalledWith("setup.welcome");
    expect(returning.request).toHaveBeenCalledWith("home");
  });

  it("holds Home's own tour back until setup is out of the way", async () => {
    const midway = fakeTour({ marks: ["setup.begun"] });
    await showWith(midway);
    expect(midway.request).not.toHaveBeenCalledWith("home");
    expect(midway.request).not.toHaveBeenCalledWith("setup.welcome");
  });

  it("asks for Home's tour once there's something on the page to explain", async () => {
    const settled = fakeTour();
    await showWith(settled);
    expect(settled.request).toHaveBeenCalledWith("home");
  });
});

// The period request failed, or hasn't answered: nothing on the page may name
// the mode's window (ticket 54).
describe("when the budget period isn't known", () => {
  const guess = (over = {}) => ({
    current: null,
    noun: "period",
    mode: "month",
    status: "active",
    term: null,
    unknown: true,
    failed: true,
    refresh: vi.fn(),
    // Derived as the provider derives it.
    pending: over.failed === false,
    ...over,
  });
  const render_ = (period, statsOver = {}) => {
    mockPeriod = period;
    fetchHomeStats.mockResolvedValue({ ...stats, ...statsOver });
    fetchTransactions.mockResolvedValue([entry]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
  };

  it("uses neutral words over the figures the stats did return", async () => {
    render_(guess(), { mode: "days" });
    expect(await screen.findByText("Left to Spend This Period")).toBeInTheDocument();
    expect(screen.getByText(/of the period passed/)).toBeInTheDocument();
    expect(screen.queryByText(/this month|the month/i)).not.toBeInTheDocument();
  });

  it("says the period couldn't load rather than that none is set up", async () => {
    const refresh = vi.fn();
    render_(guess({ refresh }), { mode: "days", period: null });
    expect(await screen.findByText("Couldn't Load Your Budget Period")).toBeInTheDocument();
    expect(screen.queryByText("No Budget Period Running Yet")).not.toBeInTheDocument();
    (await import("@testing-library/user-event")).default
      .setup()
      .click(screen.getByRole("button", { name: "Try Again" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("waits for the period before wording the figures", async () => {
    render_(guess({ failed: false }), { mode: "days" });
    await waitFor(() => expect(fetchTransactions).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByText(/Left to Spend/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Welcome back/)).not.toBeInTheDocument();
  });

  // ADR 0011: a calendar month isn't the period, so Recent shows nothing.
  it("lists no entries and no empty line once the period failed", async () => {
    render_(guess(), { emptyThisPeriod: true });
    await screen.findByText("Left to Spend This Period");
    expect(screen.getAllByText("Couldn't Load Your Budget Period")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Try Again" })).toHaveLength(1);
    expect(screen.queryByText("Chicken rice")).not.toBeInTheDocument();
    expect(screen.queryByText("Recent")).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing logged/)).not.toBeInTheDocument();
  });

  it("never shows rows asked for while the period was loading", async () => {
    mockPeriod = guess({ failed: false });
    fetchHomeStats.mockResolvedValue(stats);
    fetchTransactions
      .mockResolvedValueOnce([{ ...entry, description: "Before the period" }])
      // The period's own list is still on its way.
      .mockReturnValue(new Promise(() => {}));
    const tree = () => (
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    const { rerender } = render(tree());
    await new Promise((done) => setTimeout(done, 0));
    mockPeriod = {
      current: { start: "2026-08-05", end: "2026-08-18" },
      noun: "period",
      mode: "days",
      status: "active",
      term: null,
    };
    rerender(tree());
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByText("Before the period")).not.toBeInTheDocument();
  });

  it("lists the period's entries once it loads", async () => {
    mockPeriod = guess();
    fetchHomeStats.mockResolvedValue(stats);
    fetchTransactions.mockResolvedValue([entry]);
    const tree = () => (
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    const { rerender } = render(tree());
    await screen.findByText("Couldn't Load Your Budget Period");
    mockPeriod = {
      current: { start: "2026-08-05", end: "2026-08-18" },
      noun: "period",
      mode: "days",
      status: "active",
      term: null,
    };
    rerender(tree());
    expect(await screen.findByText("Chicken rice")).toBeInTheDocument();
    expect(fetchTransactions).toHaveBeenCalledWith({ start: "2026-08-05", end: "2026-08-18" });
    expect(screen.queryByText("Couldn't Load Your Budget Period")).not.toBeInTheDocument();
  });
});

// "N days left" is said once, under the greeting, with the window it belongs to.
describe("the date line", () => {
  const dateLine = () => screen.getByRole("heading", { level: 1 }).nextElementSibling;

  it("month mode names the month", async () => {
    await show();
    expect(dateLine().textContent).toBe("12 Aug · 20 days left in August");
    expect(screen.getAllByText(/days left/)).toHaveLength(1);
  });

  it("days mode takes the period's noun", async () => {
    mockPeriod = { ...mockPeriod, mode: "days", noun: "period" };
    await show({
      mode: "days",
      period: { start: "2026-08-01", end: "2026-08-15", days: 15, daysLeft: 4 },
    });
    expect(dateLine().textContent).toBe("12 Aug · 4 days left in this period");
  });

  it("term mode names the cycle's month", async () => {
    mockPeriod = { ...mockPeriod, mode: "term" };
    await show({
      mode: "term",
      periodIncome: 0,
      periodFunding: 1000,
      period: { start: "2026-08-01", end: "2026-08-31", days: 31, daysLeft: 20, cycle: 2, cycles: 6 },
    });
    expect(dateLine().textContent).toBe("12 Aug · 20 days left in August");
  });

  it("says day, not days, for the last one", async () => {
    await show({ period: { start: "2026-08-01", end: "2026-08-12", days: 12, daysLeft: 1 } });
    expect(dateLine().textContent).toBe("12 Aug · 1 day left in August");
  });

  it("is only the date for a brand-new user", async () => {
    fetchHomeStats.mockResolvedValue({ ...stats, newUser: true });
    fetchTransactions.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    await screen.findByText("Nothing Logged Yet");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Welcome, shaunteo");
    expect(dateLine().textContent).toBe("12 Aug");
  });

  it("says nothing while loading", () => {
    fetchHomeStats.mockReturnValue(new Promise(() => {}));
    fetchTransactions.mockReturnValue(new Promise(() => {}));
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByText(/12 Aug|days? left/)).not.toBeInTheDocument();
  });
});

// ADR 0015: the greeting uses the display name, falling back to the username.
// "Welcome" vs "Welcome back" still follows ADR 0002.
describe("the greeting's name", () => {
  const greeting = () => screen.getByRole("heading", { level: 1 }).textContent;

  it("uses the display name when there is one", async () => {
    await show({ displayName: "Mei Ling" });
    expect(greeting()).toBe("Welcome back, Mei Ling");
  });

  it("falls back to the username when it is blank", async () => {
    await show({ displayName: "" });
    expect(greeting()).toBe("Welcome back, shaunteo");
  });

  it("welcomes a brand-new user by it, without the back", async () => {
    fetchHomeStats.mockResolvedValue({ ...stats, newUser: true, displayName: "Mei Ling" });
    fetchTransactions.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    await screen.findByText("Nothing Logged Yet");
    expect(greeting()).toBe("Welcome, Mei Ling");
  });

  it("shows emoji and non-Latin names as typed", async () => {
    await show({ displayName: "陈美玲 🐼" });
    expect(greeting()).toBe("Welcome back, 陈美玲 🐼");
  });

  it("uses the account's display name while the stats have failed", async () => {
    mockAuthUser = { username: "shaun", displayName: "Mei Ling", newUser: false };
    fetchHomeStats.mockRejectedValue(new Error("offline"));
    fetchTransactions.mockResolvedValue([entry]);
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    expect(await screen.findByText("Welcome back, Mei Ling")).toBeInTheDocument();
  });
});

// Ticket 59: the app starts Home's figures before the page chunk has loaded.
describe("figures requested before the page mounted", () => {
  const mount = () =>
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );

  it("uses that answer instead of asking again", async () => {
    takeEarly.mockImplementation((name) => (name === "homeStats" ? Promise.resolve(stats) : null));
    fetchTransactions.mockResolvedValue([entry]);
    mount();
    expect(await screen.findByText(/Welcome back/)).toBeInTheDocument();
    expect(fetchHomeStats).not.toHaveBeenCalled();
  });

  it("takes the recent list for the window it knows, instead of asking again", async () => {
    mockPeriod = { current: stats.period, mode: "month", noun: "month", status: "active", term: null };
    takeEarly.mockImplementation((name) => (name === "transactions" ? Promise.resolve([entry]) : null));
    fetchHomeStats.mockResolvedValue(stats);
    mount();
    expect(await screen.findByText("Chicken rice")).toBeInTheDocument();
    expect(takeEarly).toHaveBeenCalledWith("transactions", {
      range: { start: "2026-08-01", end: "2026-08-31" },
      pending: undefined,
    });
    expect(fetchTransactions).not.toHaveBeenCalled();
  });

  it.each([
    [429, "The server is busy. Try again in a moment."],
    [500, "Check your connection and try again."],
  ])("reads a %i from it as it would from its own request, and Try Again asks afresh", async (status, body) => {
    const user = (await import("@testing-library/user-event")).default.setup();
    takeEarly.mockImplementationOnce(() => Promise.reject({ response: { status } }));
    fetchHomeStats.mockResolvedValue(stats);
    fetchTransactions.mockResolvedValue([entry]);
    mount();
    expect(await screen.findByText("Couldn't Load Your Stats")).toBeInTheDocument();
    expect(screen.getByText(body)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try Again" }));
    expect(await screen.findByText(/Welcome back/)).toBeInTheDocument();
    expect(fetchHomeStats).toHaveBeenCalledTimes(1);
  });
});

// Ticket 94: Home shifted when its data landed, because the loading screen's
// bars were shorter than the lines that replaced them.
describe("space held while loading", () => {
  // What gives a line its height and place; colour and alignment don't.
  const SIZING = /^(m[tb]-|h-|min-h-|text-(title|overline|display|\[\d)|num-display$)/;
  const lines = () =>
    [...document.querySelectorAll("[data-line]")].map(
      (el) =>
        `${el.dataset.line}: ${el.className.split(/\s+/).filter((c) => SIZING.test(c)).sort().join(" ")}`
    );
  const draw = () =>
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
  const whileLoading = () => {
    fetchHomeStats.mockResolvedValue(stats);
    fetchTransactions.mockReturnValue(new Promise(() => {}));
    const { unmount } = draw();
    const held = lines();
    unmount();
    return held;
  };
  const loaded = async () => {
    await show();
    await screen.findByText(entry.description);
    return lines();
  };

  it("holds a line of the same size for each line it will show in month mode", async () => {
    mockPeriod = { current: stats.period, mode: "month", noun: "month", status: "active", term: null };
    const held = whileLoading();
    const shown = await loaded();
    expect(held).toEqual(shown);
    expect(shown.map((l) => l.split(":")[0])).toEqual([
      "greeting", "date", "overline", "figure", "spent", "bar", "elapsed",
      "strip", "strip", "strip",
    ]);
  });

  it("also holds the line that names the window in days mode", async () => {
    mockPeriod = { current: stats.period, mode: "days", noun: "period", status: "active", term: null };
    const held = whileLoading();
    fetchHomeStats.mockReset();
    expect(held).toEqual(await loaded());
    expect(held.map((l) => l.split(":")[0])).toContain("window");
  });

  it("holds the allowance line in term mode", async () => {
    mockPeriod = {
      current: stats.period, mode: "term", noun: "month", status: "active",
      term: { start: "2026-07-01", end: "2026-12-31", months: 6 },
    };
    const held = whileLoading();
    fetchHomeStats.mockReset();
    expect(held).toEqual(await loaded());
    expect(held.map((l) => l.split(":")[0])).toContain("window");
  });
});
