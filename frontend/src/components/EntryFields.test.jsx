// The amount hero on the add, edit and repeating sheets. jsdom has no layout,
// so what's pinned here is what the sizing depends on: the figure is one
// unbreakable line, and its type size is told how long that line is. Whether it
// fits at 320px is checked in a real browser.
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  AmountHero,
  AccountOptions,
  AccountSelect,
  CategoryPicker,
  useCategoryPicker,
} from "@/components/EntryFields";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
let mockCategories = [];
vi.mock("@/hooks/useCategories", () => ({
  useCategories: () => ({
    categoriesByType: { expense: mockCategories },
    getCategory: () => undefined,
    addCategory: vi.fn(),
  }),
}));

let mockScale = 1;
vi.mock("@/hooks/useTextScale", () => ({ useTextScale: () => mockScale }));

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

  // ADR 0035 (ticket 108): at twice the text size the same digits take twice
  // the room, so the figure is sized as if it were twice as long.
  it("steps down for text drawn bigger, so it is never cut", () => {
    mockScale = 2;
    show("1000000000");
    mockScale = 1;

    const figure = screen.getByText("−$1,000,000,000.00");
    expect(figure.style.getPropertyValue("--amount-chars")).toBe("32");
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

// Ticket 80, ADR 0035: a long account name wraps to two lines inside a chip that
// never outgrows its row, so the sheet doesn't scroll sideways. jsdom has no
// layout, so this pins the classes that do it; widths are measured in the real app.
describe("the account chips", () => {
  const LONG = "W".repeat(24);
  const choice = { pickable: [{ id: "a1", name: LONG, color: "#7CB37C" }] };

  it.each([
    ["not selected", ""],
    ["selected", "a1"],
  ])("wrap a 24-character name to two lines when %s", (_, value) => {
    render(<AccountOptions type="expense" choice={choice} value={value} onChange={vi.fn()} onClose={vi.fn()} />);

    const chip = screen.getByRole("button", { name: LONG });
    expect(chip).toHaveClass("max-w-full");
    expect(chip).toHaveClass("min-h-11");
    expect(chip).not.toHaveClass("h-11");
    const name = screen.getByText(LONG);
    expect(name).toHaveClass("min-w-0", "line-clamp-2", "break-words");
    expect(name).not.toHaveClass("truncate");
  });
});

// Ticket 92, ADRs 0035 and 0041: the chosen account and the list form of the
// category picker wrap a name to two lines, then end it in an ellipsis.
const wraps = (name) => {
  expect(name).toHaveClass("min-w-0", "line-clamp-2", "break-words");
  expect(name).not.toHaveClass("truncate");
};

describe("the selected account button", () => {
  const LONG = "Everyday Spending Account";

  it("wraps the name to two lines", () => {
    render(<AccountSelect type="expense" choice={{ selected: { name: LONG, color: "#7CB37C" } }} />);

    wraps(screen.getByText(LONG));
  });
});

describe("the category list form", () => {
  const LONG = "Entertainment and Hobbies";
  function Picker() {
    return <CategoryPicker idPrefix="tx" type="expense" value={LONG} onChange={vi.fn()} picker={useCategoryPicker()} />;
  }

  // 13 is the first count that turns the grid into a list.
  it("wraps names to two lines on the button and in the rows, with no line underneath", async () => {
    mockCategories = [LONG, ...Array.from({ length: 12 }, (_, i) => `Cat ${i}`)].map((name) => ({
      name,
      color: "#888888",
      icon: () => null,
    }));
    const user = userEvent.setup();
    const { container } = render(<Picker />);

    const field = screen.getByRole("button", { name: LONG });
    wraps(within(field).getByText(LONG));
    await user.click(field);

    const row = within(screen.getByRole("list")).getByRole("button", { name: LONG });
    wraps(within(row).getByText(LONG));
    expect(row).toHaveClass("min-h-11");
    expect(container.querySelector("#tx-category-name")).toBeNull();
  });
});
