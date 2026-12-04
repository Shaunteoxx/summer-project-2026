// Ticket 102 (ADR 0035): what friends paid back is never cut. It steps down to
// 12px beside "paid back", then takes its own line at full size. jsdom has no
// layout, so these pin the rule; the measured widths are in the ticket's report.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

import * as fit from "@/lib/fit";

vi.mock("@/lib/fit", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, fitBesideCss: vi.fn(real.fitBesideCss), textWidth: vi.fn(real.textWidth) };
});
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [] }) }));

import PaidBackField from "@/components/PaidBackField";
import LedgerRow from "@/components/LedgerRow";

const field = (paidBack) =>
  render(
    <PaidBackField
      type="expense"
      amount="200000"
      paidBack={paidBack}
      choice={{ available: false }}
      onChange={vi.fn()}
      onOpenCalculator={vi.fn()}
      setPickerOpen={vi.fn()}
    />
  );

beforeEach(() => vi.clearAllMocks());

describe("the paid-back figure", () => {
  it("is whole, in a line it can have to itself", () => {
    field(123456);
    const amount = screen.getByText("+$123,456.00");
    expect(amount).not.toHaveClass("truncate");
    expect(amount.parentElement).not.toHaveClass("truncate");
    expect(amount.parentElement).toHaveClass("flex-wrap");
    expect(amount.parentElement).toHaveStyle({ containerType: "inline-size" });
    expect(amount.parentElement).toHaveTextContent("+$123,456.00paid back");
    expect(fit.fitBesideCss).toHaveBeenCalledWith(
      "+$123,456.00",
      expect.objectContaining({ max: 15, reserve: "4.5em" })
    );
  });

  it("lets the field grow past one line's height", () => {
    field(123456);
    const button = screen.getByRole("button", { name: /^Paid back by friends/ });
    expect(button).toHaveClass("min-h-12", "h-auto");
    expect(button).not.toHaveClass("h-12");
  });

  it("keeps the empty field's label as it was", () => {
    field(0);
    expect(screen.getByText("Paid back by friends")).toHaveClass("truncate");
  });
});

describe("a ledger row's paid-back line", () => {
  const row = (t) =>
    render(
      <ul>
        <LedgerRow t={t} category={{ color: "#888", icon: () => null }} onEdit={vi.fn()} onDelete={vi.fn()} />
      </ul>
    );
  const bill = {
    _id: "b",
    date: "2026-09-02T00:00:00.000Z",
    type: "expense",
    amount: 200000,
    category: "Food",
    description: "Dinner",
  };
  const names = () => screen.getByText("Food", { exact: false, selector: "span.break-words" });

  it("has the amounts on a line of its own that is never clamped", () => {
    row({ ...bill, paidBack: 123456 });
    const paid = screen.getByText("$123,456.00 of $200,000.00 paid back", { selector: "span.text-meta" });
    expect(paid).not.toHaveClass("line-clamp-2");
    // Category and account are names, so they still stop at two lines.
    expect(names()).toHaveClass("line-clamp-2");
    expect(names()).not.toHaveTextContent("paid back");
  });

  // So the row's own figure drops below rather than squeezing these until one
  // breaks: the text's column asks for the widest of them, at the meta's size.
  it("keeps room for its widest amount", () => {
    row({ ...bill, paidBack: 123456 });
    expect(fit.textWidth).toHaveBeenCalledWith("$200,000.00", 12.5);
  });

  it("still wraps to two lines on an ordinary row", () => {
    row(bill);
    expect(names()).toHaveClass("line-clamp-2");
  });
});
