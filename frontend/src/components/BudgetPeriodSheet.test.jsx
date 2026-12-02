// The Budget Period sheet says each thing once (UI review #18): one line for
// the mode you're in, and the re-score warning only where you're about to
// switch.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

let mockPeriod;
const setPeriodMode = vi.fn(() => Promise.resolve());

vi.mock("@/hooks/useBudgetPeriod", () => ({ useBudgetPeriod: () => mockPeriod }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ refresh: vi.fn() }) }));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/tour/TourProvider", () => ({ useTour: () => {} }));
vi.mock("@/api/endpoints", () => ({
  setPeriodMode: (...args) => setPeriodMode(...args),
  startPeriod: vi.fn(),
  updatePeriod: vi.fn(),
  deletePeriod: vi.fn(),
  startTerm: vi.fn(),
  updateTerm: vi.fn(),
  deleteTerm: vi.fn(),
}));

import BudgetPeriodSheet from "@/components/BudgetPeriodSheet";

const MONTH_LINE = "Runs from the 1st to the end of each month.";
const DAYS_LINE = "Runs for as many days as you pick, like a fortnight.";
const TERM_LINE = "One lump sum, spread over several months.";
const WARNING = "Your streak is re-scored. Entries stay, and switching back undoes it.";
const TERM_PANEL = "Log the money as income. Each month gets a share, and overspending shrinks the rest.";

const period = (extra) => ({
  mode: "month",
  status: "active",
  current: null,
  previous: null,
  history: [],
  term: null,
  refresh: vi.fn(),
  ...extra,
});

const running = { id: "p1", start: "2026-11-01", end: "2026-11-14", days: 14, daysLeft: 3, savesTotal: 1 };

// A sentence with a bold part is still one sentence to the reader.
const sentence = (text) =>
  screen.getByText((_, el) => el.tagName === "P" && el.textContent.replace(/\s+/g, " ").trim() === text);

const show = () => render(<BudgetPeriodSheet open onClose={() => {}} />);

beforeEach(() => {
  vi.clearAllMocks();
  mockPeriod = period();
});

describe("the line for the mode you're in", () => {
  it("month", () => {
    show();
    expect(screen.getByText(MONTH_LINE)).toBeInTheDocument();
    expect(screen.queryByText(/re-score/)).not.toBeInTheDocument();
  });

  it("days", () => {
    mockPeriod = period({ mode: "days", status: "none" });
    show();
    expect(screen.getByText(DAYS_LINE)).toBeInTheDocument();
    expect(screen.queryByText(/re-score/)).not.toBeInTheDocument();
  });

  it("allowance leaves it to the panel copy", () => {
    mockPeriod = period({ mode: "term", status: "none" });
    show();
    expect(screen.queryByText(TERM_LINE)).not.toBeInTheDocument();
    expect(screen.getByText(TERM_PANEL)).toBeInTheDocument();
    expect(screen.getByText("The day the money arrived.")).toBeInTheDocument();
    expect(screen.queryByText(/re-score/)).not.toBeInTheDocument();
  });
});

describe("the confirm step", () => {
  it.each([
    ["month", "days", "Days", DAYS_LINE],
    ["month", "term", "Allowance", TERM_LINE],
    ["days", "month", "Month", MONTH_LINE],
  ])("%s to %s: that mode's line, the warning, Cancel and Switch", async (mode, _to, tab, line) => {
    mockPeriod = period({ mode, status: mode === "month" ? "active" : "none" });
    show();
    await userEvent.click(screen.getByRole("button", { name: tab }));

    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch" })).toBeInTheDocument();
    // One mode line at a time: the one being proposed.
    expect(screen.queryByText(mode === "month" ? MONTH_LINE : DAYS_LINE)).not.toBeInTheDocument();
  });

  it("leaves the panel alone until Switch is tapped", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Allowance" }));

    expect(screen.queryByText(TERM_PANEL)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("How Many Months")).not.toBeInTheDocument();
    expect(setPeriodMode).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Switch" }));
    expect(setPeriodMode).toHaveBeenCalledWith("term");
  });

  it("goes back to the running mode's line on Cancel", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Days" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByText(MONTH_LINE)).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });
});

describe("days mode", () => {
  it("says when the running period ends, and no more", () => {
    mockPeriod = period({ mode: "days", current: { ...running, start: "2026-12-01", end: "2026-12-14" } });
    show();
    expect(sentence("Runs to 14 Dec 2026.")).toBeInTheDocument();
  });

  it("says a lapsed period has ended", () => {
    mockPeriod = period({ mode: "days", status: "lapsed", previous: running });
    show();
    expect(
      sentence("Your last period, 1 – 14 Nov, has ended. Start another to keep tracking.")
    ).toBeInTheDocument();
  });

  it("asks once, briefly, before removing the running period", async () => {
    mockPeriod = period({ mode: "days", current: running });
    show();
    await userEvent.click(screen.getByRole("button", { name: "Remove This Period" }));
    expect(
      sentence("Remove 1 – 14 Nov? Its days leave your streak. Transactions are kept.")
    ).toBeInTheDocument();
  });
});

describe("the running allowance's countdown", () => {
  it.each([
    [1, "1 day left"],
    [2, "2 days left"],
  ])("with %i to go says %s", (daysLeft, words) => {
    const current = { ...running, cycle: 2, cycles: 4, daysLeft };
    mockPeriod = period({ mode: "term", current });
    show();
    expect(sentence(`Month 2 of 4 · ${words}`)).toBeInTheDocument();
  });
});

describe("past periods at a narrow width (ADR 0035, ticket 42)", () => {
  it("wraps a period's dates instead of cutting them, and lets its totals wrap too", () => {
    mockPeriod = period({
      mode: "days",
      history: [
        { id: "a", start: "2026-03-27", end: "2026-04-09", days: 14, savings: 1000000000 },
      ],
    });
    show();
    const label = screen.getByText("27 Mar – 9 Apr");
    expect(label.className).toMatch(/line-clamp-2/);
    expect(label.className).not.toMatch(/\btruncate\b/);
    // The figure stays whole; it may take a line of its own.
    expect(screen.getByText(/14 days · \$1,000,000,000\.00/)).toBeInTheDocument();
    expect(label.parentElement.className).toMatch(/flex-wrap/);
  });
});
