// Ticket 52 (N1): a row's accessible name stays "Edit <description>"; what the
// name drops (amount, category, account, day or schedule) is its description.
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
import RecurringSheet from "@/components/RecurringSheet";

const describedBy = (button) =>
  button
    .getAttribute("aria-describedby")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

const row = (t, account = accounts[0]) =>
  render(
    <ul>
      <LedgerRow
        t={t}
        category={{ name: t.category, color: "#888" }}
        account={account}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    </ul>
  );

describe("a ledger row", () => {
  const kopi = {
    _id: "t1", description: "Kopi", amount: 4.5, type: "expense",
    category: "F & B", accountId: "a1", date: "2026-12-01T00:00:00.000Z",
  };

  it("keeps its name and describes amount, category, account and day", () => {
    row(kopi);
    const button = screen.getByRole("button", { name: "Edit Kopi" });
    expect(describedBy(button)).toBe("Spent $4.50, F & B, Bartholomew Joint Saving, 1 Dec");
  });

  it("says income was received", () => {
    row({ ...kopi, type: "income", amount: 20, category: "Allowance" });
    const button = screen.getByRole("button", { name: "Edit Kopi" });
    expect(describedBy(button)).toBe("Received $20.00, Allowance, Bartholomew Joint Saving, 1 Dec");
  });

  it("leaves out an account the entry never had, and says what a shared bill brought back", () => {
    row({ ...kopi, accountId: null, paidBack: 1.5 }, null);
    const button = screen.getByRole("button", { name: "Edit Kopi" });
    expect(describedBy(button)).toBe("Spent $3.00, F & B, $1.50 of $4.50 paid back, 1 Dec");
  });

  it("reads a huge amount and a long description whole", () => {
    const long = "Bartholomew Wolfeschlegelsteinhausenbergerdorff the long purchase";
    row({ ...kopi, description: long, amount: 999999999 });
    const button = screen.getByRole("button", { name: `Edit ${long}` });
    expect(describedBy(button)).toContain("Spent $999,999,999.00");
  });

  it("leaves the day off a row with no date rather than printing nonsense", () => {
    row({ ...kopi, date: undefined });
    const text = describedBy(screen.getByRole("button", { name: "Edit Kopi" }));
    expect(text).toBe("Spent $4.50, F & B, Bartholomew Joint Saving");
  });
});

describe("a repeating entry row", () => {
  const rule = {
    id: "r1", description: "Spotify", amount: 11.98, type: "expense",
    category: "Shopping", accountId: "a1", frequency: "monthly", dayOfMonth: 28,
    startKey: "2026-12-28", paused: false,
  };
  const show = (over = {}) =>
    render(
      <RecurringSheet open onClose={vi.fn()} rules={[{ ...rule, ...over }]}
        onAdd={vi.fn()} onUpdate={vi.fn()} onRemove={vi.fn()} />
    );

  it("keeps its name and describes amount, schedule, category and account", () => {
    show();
    const button = screen.getByRole("button", { name: "Edit Spotify" });
    expect(describedBy(button)).toBe(
      "−$11.98 Monthly on the 28th · Shopping · Bartholomew Joint Saving"
    );
  });

  it("says when a rule is paused, and reads income and weekly rules", () => {
    show({ type: "income", frequency: "weekly", weekday: 2, accountId: null, paused: true });
    const button = screen.getByRole("button", { name: "Edit Spotify" });
    expect(describedBy(button)).toBe("+$11.98 Weekly on Tuesday · Shopping · Paused");
  });
});
