// ADR 0035: names and labels wrap to two lines and then end in an ellipsis,
// instead of being cut to one line. jsdom has no layout, so these pin the
// wrapping classes; the real-app measurement at 320px and 375px is in the
// ticket 87 report.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [] }) }));
vi.mock("@/lib/ledgerFocus", () => ({ fromKeyboard: () => ({}) }));

const LONG = "Bartholomew Joint Saving";
const accounts = [{ id: "a1", name: LONG, color: "#7CB37C", archived: false }];
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    accounts,
    active: accounts,
    hasAccounts: true,
    getAccount: (id) => accounts.find((a) => a.id === id),
    addAccount: vi.fn(),
    updateAccount: vi.fn(),
    removeAccount: vi.fn(),
  }),
}));
vi.mock("@/hooks/useCategories", async () => {
  const { Tag } = await import("lucide-react");
  const cat = (name, type) => ({ name, type, color: "#888", icon: Tag });
  return {
    useCategories: () => ({
      categoriesByType: { expense: [cat("Shopping", "expense")], income: [cat("Allowance", "income")] },
      getCategory: (name) => cat(name, "expense"),
      addCategory: vi.fn(),
    }),
  };
});

import LedgerRow from "@/components/LedgerRow";
import AccountsSheet from "@/components/AccountsSheet";
import AccountFilterSheet from "@/components/AccountFilterSheet";
import RecurringSheet from "@/components/RecurringSheet";

const wraps = (el) => {
  expect(el).toHaveClass("line-clamp-2");
  expect(el).toHaveClass("break-words");
  expect(el).not.toHaveClass("truncate");
};

describe("long names wrap to two lines", () => {
  const entry = {
    _id: "t1",
    description: "Bartholomew Wolfeschlegelsteinhausenbergerdorff the long purchase",
    amount: 4.5,
    type: "expense",
    category: "Allowance",
    accountId: "a1",
  };
  const renderRow = () =>
    render(
      <ul>
        <LedgerRow
          t={entry}
          category={{ name: "Allowance", color: "#888" }}
          account={accounts[0]}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
        />
      </ul>
    );

  it("an entry row's description", () => {
    renderRow();
    wraps(screen.getByText(entry.description));
  });

  it("an entry row's category and account line", () => {
    renderRow();
    const meta = screen.getByText((_, el) => el?.textContent === `Allowance · ${LONG}` && el.tagName === "SPAN");
    wraps(meta);
    // `block` would override line-clamp's own display and the clamp would do nothing.
    expect(meta).not.toHaveClass("block");
  });

  it("an entry row lets a huge amount drop to its own line rather than squeeze the name", () => {
    renderRow();
    const button = screen.getByRole("button", { name: `Edit ${entry.description}` });
    expect(button).toHaveClass("flex-wrap");
    // The amount keeps to the right when it has a line to itself.
    expect(screen.getByText("−$4.50")).toHaveClass("ml-auto");
    // The text keeps a floor of room before the amount is moved.
    expect(screen.getByText(entry.description).closest("span.min-w-\\[5rem\\]")).not.toBeNull();
  });

  it("an account's name in the accounts sheet", () => {
    render(<AccountsSheet open onClose={vi.fn()} />);
    wraps(screen.getByText(LONG));
  });

  it("an account's name in the account filter", () => {
    render(
      <AccountFilterSheet open onClose={vi.fn()} accounts={accounts} selectedId="" onSelect={vi.fn()} />
    );
    wraps(screen.getByText(LONG));
  });

  it("a repeating entry's description", () => {
    const rule = {
      id: "r1", description: "Monthly allowance from Bartholomew Wolfeschlegelsteinhausen",
      amount: 11.98, type: "expense", category: "Shopping", accountId: null,
      frequency: "monthly", dayOfMonth: 28, startKey: "2026-12-28", paused: false,
    };
    render(
      <RecurringSheet open onClose={vi.fn()} rules={[rule]} onAdd={vi.fn()} onUpdate={vi.fn()} onRemove={vi.fn()} />
    );
    wraps(screen.getByText(rule.description));
    // The amount moves to its own line before the name is squeezed away.
    expect(screen.getByText("−$11.98").parentElement).toHaveClass("flex-wrap");
    expect(screen.getByText("−$11.98")).toHaveClass("ml-auto");
  });
});
