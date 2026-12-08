// Move Money on a phone, where the amount is a button that opens the keypad.
// ADR 0010: thousands are grouped, and what is saved is the plain number.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import TransferSheet from "@/components/TransferSheet";
import { addTransfer } from "@/api/endpoints";
import * as fit from "@/lib/fit";

vi.mock("@/lib/fit", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, fitText: vi.fn(real.fitText) };
});
let mockScale = 1;
vi.mock("@/hooks/useTextScale", () => ({ useTextScale: () => mockScale }));

vi.mock("@/api/endpoints", () => ({ addTransfer: vi.fn() }));
vi.mock("@/hooks/useCoarsePointer", () => ({ useCoarsePointer: () => true }));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
const errorToast = vi.fn();
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: () => {}, error: (...args) => errorToast(...args) }),
}));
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
  beforeEach(() => {
    addTransfer.mockResolvedValue({});
  });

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

  // ADR 0044: a write limit is said in a toast, and the sheet stays open on
  // what was typed so nothing is entered twice.
  it("shows a write-limit refusal (429) as a toast and keeps the sheet and amount", async () => {
    const message = "You've added 200 entries today, the daily limit. It resets at midnight.";
    // What api/client.js rejects with: an Error carrying the server's answer.
    const refusal = Object.assign(new Error("Request failed with status code 429"), {
      response: { status: 429, data: { message } },
    });
    // Once: the describe's beforeEach returns the mock, which vitest calls as
    // cleanup, and a permanent rejection would fail the test from there.
    addTransfer.mockRejectedValueOnce(refusal);
    const onClose = vi.fn();
    render(<TransferSheet open onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: /^Amount, not set/ }));
    const keypad = screen.getByRole("button", { name: "Clear" });
    [..."25"].forEach((key) => fireEvent.keyDown(keypad, { key }));
    fireEvent.click(screen.getByRole("button", { name: /^Use \$/ }));

    fireEvent.click(screen.getByRole("button", { name: "Move Money" }));

    await waitFor(() => expect(errorToast).toHaveBeenCalledWith(message));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Amount, 25.00/ })).toBeInTheDocument();
    expect(screen.queryByText(message)).not.toBeInTheDocument();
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

// Ticket 121 (ADR 0035): the amount steps down with the text scale, then takes
// its own line. 0.62em a figure is what this font measures (0.63 is used): $1,000,000,000.00
// is 266px wide at 32px. jsdom has no layout, so these pin what the sizing and
// the wrap are told; the sizes are measured in the ticket's report.
describe("the Move Money amount at large text", () => {
  afterEach(() => {
    mockScale = 1;
  });

  /** The column the amount shares a wrapping row with the date in. */
  const column = (button) => button.parentElement;

  it.each([
    // 14 figures' worth at the 12px floor, plus 26px of padding and border.
    [1, 14, "132px"],
    [2, 28, "238px"],
  ])("is sized and given room for text drawn %i times as big", (scale, chars, room) => {
    mockScale = scale;

    const col = column(enter("1000000000"));

    expect(fit.fitText).toHaveBeenLastCalledWith("amount", chars, "16px", {
      min: "12px",
      em: 0.63,
    });
    expect(col.style.getPropertyValue("--amount-room")).toBe(room);
    expect(col).toHaveClass("basis-[max(calc(50%_-_6px),var(--amount-room))]");
    expect(col.parentElement).toHaveClass("flex", "flex-wrap");
  });

  it("lets its button grow taller than 44px with the text", () => {
    const button = enter("5");

    expect(button).toHaveClass("min-h-11");
    expect(button).not.toHaveClass("h-11");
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
