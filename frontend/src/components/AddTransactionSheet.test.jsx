// What the entry sheet shows about itself: the submit button's two states, and
// (further down) its labels and the date. Saving and the ledger are covered by
// the page's suite.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitForElementToBeRemoved } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AddTransactionSheet from "@/components/AddTransactionSheet";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [], addRule: vi.fn() }) }));
let mockAccounts = [];
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    accounts: mockAccounts,
    active: mockAccounts,
    hasAccounts: mockAccounts.length > 0,
    getAccount: (id) => mockAccounts.find((a) => a.id === id),
    defaultAccountId: () => mockAccounts[0]?.id ?? "",
    rememberAccount: vi.fn(),
  }),
}));
vi.mock("@/hooks/useCategories", async () => {
  const { Tag } = await import("lucide-react");
  const cat = (name, type) => ({ name, type, color: "#888", icon: Tag });
  return {
    useCategories: () => ({
      categoriesByType: { expense: [cat("F & B", "expense")], income: [cat("Job", "income")] },
      getCategory: (name) => cat(name),
      addCategory: vi.fn(),
    }),
  };
});

afterEach(() => {
  cleanup();
  mockAccounts = [];
});

const open = (props = { type: "expense" }) =>
  render(<AddTransactionSheet onClose={vi.fn()} {...props} />);

/** Open the keypad, type, and put the figure on the entry. */
const enterAmount = async (user, keys) => {
  await user.click(screen.getByRole("button", { name: /^Amount,/ }));
  const keypad = screen.getByRole("button", { name: "Clear" });
  for (const key of keys) fireEvent.keyDown(keypad, { key });
  fireEvent.click(screen.getByRole("button", { name: /^Use/ }));
};

const existing = {
  id: "t1",
  type: "expense",
  description: "Kopi",
  amount: 1.8,
  category: "F & B",
  date: "2026-08-05T00:00:00.000Z",
};

const expectOff = () =>
  expect(screen.getByRole("button", { name: "Enter an amount" })).toHaveAttribute(
    "aria-disabled",
    "true"
  );

const expectOn = (name) => {
  const button = screen.getByRole("button", { name });
  expect(button).toBeEnabled();
  expect(button).not.toHaveAttribute("aria-disabled");
};

describe("the submit button says what's missing", () => {
  it("is off and asks for an amount while there is none", () => {
    open();

    expectOff();
    expect(screen.queryByRole("button", { name: "Add Expense" })).not.toBeInTheDocument();
  });

  it.each([
    ["expense", "Add Expense"],
    ["income", "Add Income"],
  ])("reads for an %s once there is an amount", async (type, label) => {
    const user = userEvent.setup();
    open({ type });

    await enterAmount(user, "12");

    expectOn(label);
  });

  it("keeps the amount when the keypad is cleared and closed without using it", async () => {
    const user = userEvent.setup();
    open();
    await enterAmount(user, "12");

    await user.click(screen.getByRole("button", { name: /^Amount,/ }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.click(screen.getByRole("button", { name: "Back to form" }));

    expectOn("Add Expense");
  });

  it("is off again once the draft's amount is cleared by reopening the sheet", async () => {
    const user = userEvent.setup();
    const { rerender } = open();
    await enterAmount(user, "12");

    rerender(<AddTransactionSheet type={null} onClose={vi.fn()} />);
    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));
    rerender(<AddTransactionSheet type="expense" onClose={vi.fn()} />);

    expectOff();
  });

  it("shows an edited entry's amount and is on", () => {
    open({ editing: existing });

    expect(
      screen.getByRole("button", { name: "Amount, 1.80 dollars. Opens calculator." })
    ).toBeInTheDocument();
    expectOn("Save Changes");
  });
});
