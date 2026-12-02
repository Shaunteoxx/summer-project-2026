// Move Money on a phone, where the amount is a button that opens the keypad.
// ADR 0010: thousands are grouped, and what is saved is the plain number.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import TransferSheet from "@/components/TransferSheet";
import { addTransfer } from "@/api/endpoints";

vi.mock("@/api/endpoints", () => ({ addTransfer: vi.fn() }));
vi.mock("@/hooks/useCoarsePointer", () => ({ useCoarsePointer: () => true }));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: () => {} }) }));
const accounts = [
  { id: "a", name: "Bank", color: "#3366ff" },
  { id: "b", name: "Cash", color: "#22aa66" },
];
vi.mock("@/hooks/useAccounts", () => ({ useAccounts: () => ({ active: accounts }) }));

/** Open the sheet and type an amount on its keypad. */
const enter = (amount) => {
  render(<TransferSheet open onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /^Amount, not set/ }));
  const keypad = screen.getByRole("button", { name: "Clear" });
  [...amount].forEach((key) => fireEvent.keyDown(keypad, { key }));
  fireEvent.click(screen.getByRole("button", { name: /^Use \$/ }));
  return screen.getByRole("button", { name: /^Amount, / });
};

describe("the Move Money amount", () => {
  beforeEach(() => addTransfer.mockResolvedValue({}));

  it.each([
    ["5", "5.00"],
    ["1000", "1,000.00"],
    ["1234567.5", "1,234,567.50"],
    ["1000000000", "1,000,000,000.00"],
  ])("groups the thousands of %s", (typed, shown) => {
    const button = enter(typed);

    expect(button).toHaveTextContent(shown);
    expect(button).toHaveAccessibleName(`Amount, ${shown} dollars. Opens calculator.`);
  });

  it("titles its keypad Amount", () => {
    render(<TransferSheet open onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /^Amount, not set/ }));

    expect(screen.getByRole("heading", { name: "Amount" })).toBeInTheDocument();
  });

  it("saves the plain number", async () => {
    enter("1234567.5");

    fireEvent.click(screen.getByRole("button", { name: "Move Money" }));

    await waitFor(() =>
      expect(addTransfer).toHaveBeenCalledWith(expect.objectContaining({ amount: 1234567.5 }))
    );
  });

  // jsdom has no layout: this pins what the sizing depends on. The largest
  // amount is measured at 320px in a real browser.
  it("is told its width so it can shrink rather than be cut off", () => {
    const figure = enter("1000000000").firstElementChild.firstElementChild;

    // 16 characters, with each comma or point counting as half.
    expect(figure).toHaveTextContent("1,000,000,000.00");
    expect(figure.style.getPropertyValue("--amount-chars")).toBe("14");
    expect(figure).toHaveClass("whitespace-nowrap");
  });
});

describe("a long account name on a Move Money pill (ADR 0035, ticket 42)", () => {
  it("wraps to two lines and stays inside the sheet", () => {
    render(<TransferSheet open onClose={vi.fn()} />);
    const name = screen.getAllByText("Bank")[0];
    const pill = name.closest("button");
    expect(name.className).toMatch(/line-clamp-2/);
    expect(name.className).toMatch(/break-words/);
    expect(pill.className).toMatch(/max-w-full/);
    expect(pill.className).toMatch(/min-h-11/);
  });
});
