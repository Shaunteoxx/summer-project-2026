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
  it.each([
    ["5", "expense", "−$5.00"],
    ["1000000000", "expense", "−$1000000000.00"],
    ["1000000000", "income", "+$1000000000.00"],
    ["", "expense", "$0.00"],
  ])("keeps %j (%s) on one line, sized for its length", (amount, type, shown) => {
    show(amount, type);

    const figure = screen.getByText(shown);
    expect(figure).toHaveClass("whitespace-nowrap");
    expect(figure.style.getPropertyValue("--amount-chars")).toBe(String(shown.length));
  });
});
