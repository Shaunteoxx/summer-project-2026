// Ticket 100 (ADR 0035): an entry row's amount is never broken or cut. It steps
// down to 12px beside the row's text, then takes its own line at full size.
// jsdom drops the container-query formula, so these pin which rule each list
// asks for; the measured sizes are in the ticket's report.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import * as fit from "@/lib/fit";

vi.mock("@/lib/fit", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, fitBesideCss: vi.fn(real.fitBesideCss) };
});
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-09-15",
}));
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [] }) }));
vi.mock("@/hooks/useChartColors", () => ({ useChartColors: () => ({}) }));
vi.mock("@/hooks/useCategories", () => ({
  useCategories: () => ({ getCategory: () => ({ color: "#666", icon: () => null }) }),
}));

import EntryAmount from "@/components/EntryAmount";
import LedgerRow from "@/components/LedgerRow";
import DailySpendingCard from "@/components/DailySpendingCard";

const huge = {
  _id: "big",
  date: "2026-09-02T00:00:00.000Z",
  type: "income",
  amount: 1e9,
  category: "Allowance",
  description: "Windfall",
};
const TEXT = "+$1,000,000,000.00";

const asked = (reserve) =>
  expect(fit.fitBesideCss).toHaveBeenCalledWith(TEXT, expect.objectContaining({ max: 15, reserve }));

// The row the amount is a flex item of: it wraps, and is what 100cqw measures.
const expectRoomToWrap = (amount) => {
  expect(amount.parentElement).toHaveClass("flex-wrap");
  expect(amount.parentElement).toHaveStyle({ containerType: "inline-size" });
  expect(amount).toHaveClass("ml-auto");
  expect(amount).not.toHaveClass("truncate");
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("an entry's amount", () => {
  it("is sized beside the tile and the 5rem the text keeps", () => {
    render(<EntryAmount entry={huge} />);
    asked("(58px + 5rem)");
  });

  it("is sized against the room a list says its text keeps", () => {
    render(<EntryAmount entry={huge} nameRoom="max(5rem, 5em)" />);
    asked("(58px + max(5rem, 5em))");
  });
});

describe("every list of entry rows", () => {
  it("gives the amount a line to move to in the ledger", () => {
    render(
      <ul>
        <LedgerRow t={huge} category={{ color: "#888", icon: () => null }} onEdit={vi.fn()} onDelete={vi.fn()} />
      </ul>
    );
    expectRoomToWrap(screen.getByText(TEXT));
  });

  it("gives the amount a line to move to in the calendar's day sheet", async () => {
    render(
      <DailySpendingCard
        transactions={[huge, { ...huge, _id: "kopi", type: "expense", amount: 2, description: "Kopi" }]}
        period={{ start: "2026-09-01", end: "2026-09-20", days: 20 }} />
    );
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(/^2 Sep:/));
    await user.click(screen.getByTestId("day-strip"));
    expectRoomToWrap(within(screen.getByRole("dialog")).getByText(TEXT));
  });
});

// Ticket 116 (ADR 0041): as on Home's Recent, a name keeps at least 5em and the
// amount moves down instead.
describe("the room a name keeps", () => {
  const kept = (name) => {
    const column = screen.getByText(name).closest('[class*="flex-1"]');
    expect(column.style.minWidth).toBe("max(5rem, 5em)");
    asked("(58px + max(5rem, 5em))");
  };

  it("is 5em in the ledger", () => {
    render(
      <ul>
        <LedgerRow t={huge} category={{ color: "#888", icon: () => null }} onEdit={vi.fn()} onDelete={vi.fn()} />
      </ul>
    );
    kept(huge.description);
  });

  it("is 5em in the calendar's day sheet", async () => {
    render(
      <DailySpendingCard
        transactions={[huge, { ...huge, _id: "kopi", type: "expense", amount: 2, description: "Kopi" }]}
        period={{ start: "2026-09-01", end: "2026-09-20", days: 20 }} />
    );
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(/^2 Sep:/));
    await user.click(screen.getByTestId("day-strip"));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByText("Kopi").closest('[class*="flex-1"]').style.minWidth).toBe("max(5rem, 5em)");
    asked("(58px + max(5rem, 5em))");
  });
});

// Ticket 125 (ADR 0035): a shared bill's text column keeps a wider room, for
// its "paid back" line, so the amount has to be sized against that same room.
// A font-size can't say "100%" (it would mean the parent's font size), so the
// amount's copy of the cap is 100cqw: the same width, the row's.
describe("a shared bill's room", () => {
  const shared = { ...huge, type: "expense", amount: 123456789, paidBack: 49382715.6, description: "Rent split" };

  it("is the room the amount is sized against", () => {
    render(
      <ul>
        <LedgerRow t={shared} category={{ color: "#888", icon: () => null }} onEdit={vi.fn()} onDelete={vi.fn()} />
      </ul>
    );
    const room = screen.getByText("Rent split").closest('[class*="flex-1"]').style.minWidth;
    // Wider than a plain row's, or this isn't the case under test.
    expect(room).not.toBe("max(5rem, 5em)");
    expect(room).toContain("100%");
    expect(fit.fitBesideCss).toHaveBeenCalledWith(
      expect.stringMatching(/^−\$/),
      expect.objectContaining({ reserve: `(58px + ${room.replace("100%", "100cqw")})` })
    );
  });
});
