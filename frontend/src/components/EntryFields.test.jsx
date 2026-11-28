// The amount hero on the add, edit and repeating sheets. jsdom has no layout,
// so what's pinned here is what the sizing depends on: the figure is one
// unbreakable line, and its type size is told how long that line is. Whether it
// fits at 320px is checked in a real browser.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { AmountHero } from "@/components/EntryFields";

const show = (amount, type = "expense") =>
  render(<AmountHero id="amount" amount={amount} type={type} onOpen={vi.fn()} />);

describe("the amount hero", () => {
  // A comma or point is about half as wide as a figure, so it counts as half.
  it.each([
    ["5", "expense", "−$5.00", "5.5"],
    ["100000", "expense", "−$100,000.00", "11"],
    ["1000000000", "expense", "−$1,000,000,000.00", "16"],
    ["1000000000", "income", "+$1,000,000,000.00", "16"],
    ["", "expense", "$0.00", "4.5"],
  ])("keeps %j (%s) on one line, sized for its width", (amount, type, shown, units) => {
    show(amount, type);

    const figure = screen.getByText(shown);
    expect(figure).toHaveClass("whitespace-nowrap");
    expect(figure.style.getPropertyValue("--amount-chars")).toBe(units);
  });

  // ADR 0010: thousands are grouped, as in every list and total.
  it.each([
    ["1", "−$1.00"],
    ["100", "−$100.00"],
    ["1000", "−$1,000.00"],
    ["10000", "−$10,000.00"],
    ["1234567.5", "−$1,234,567.50"],
  ])("groups the thousands of %j", (amount, shown) => {
    show(amount);

    expect(screen.getByRole("button")).toHaveTextContent(shown);
  });

  it("reads the grouped figure to a screen reader", () => {
    show("1000");

    expect(
      screen.getByRole("button", { name: "Amount, 1,000.00 dollars. Opens calculator." })
    ).toBeInTheDocument();
  });
});
