// ADR 0040: an archived account and a paused repeating entry keep full-contrast
// text and carry a tag, instead of being dimmed below 4.5:1. The contrast
// itself is measured by `npm run audit` (its fixtures hold both); these pin
// that nothing dims them and that the state is a word, which a screen reader
// reads too.
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [] }) }));

const accounts = [
  { id: "a1", name: "Everyday", color: "#7CB37C", archived: false },
  { id: "a2", name: "Old Card", color: "#68c", archived: true },
];
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    accounts,
    active: accounts.filter((a) => !a.archived),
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

import AccountsSheet from "@/components/AccountsSheet";
import RecurringSheet from "@/components/RecurringSheet";

describe("an archived account", () => {
  it("keeps full-contrast text and says Archived", () => {
    render(<AccountsSheet open onClose={() => {}} />);
    const row = screen.getByText("Old Card").closest("li");
    expect(row.className).not.toMatch(/opacity-/);
    expect(within(row).getByText("Archived")).toBeInTheDocument();
    expect(within(screen.getByText("Everyday").closest("li")).queryByText("Archived")).toBeNull();
  });
});

describe("a paused repeating entry", () => {
  const rule = (extra) => ({
    id: "r1",
    description: "Spotify",
    amount: 11.98,
    type: "expense",
    category: "Shopping",
    frequency: "monthly",
    dayOfMonth: 28,
    startKey: "2026-12-28",
    ...extra,
  });
  const show = (r) =>
    render(
      <RecurringSheet open onClose={() => {}} rules={[r]} onAdd={vi.fn()} onUpdate={vi.fn()} onRemove={vi.fn()} />
    );

  it("keeps full-contrast text and carries a Paused tag", () => {
    show(rule({ paused: true }));
    const row = screen.getByText("Spotify").closest("li");
    expect(row.className).not.toMatch(/opacity-/);
    expect(within(row).getByText("Paused")).toBeInTheDocument();
  });

  it("announces the state with the entry's other details", () => {
    show(rule({ paused: true }));
    const edit = screen.getByRole("button", { name: "Edit Spotify" });
    const ids = edit.getAttribute("aria-describedby").split(" ");
    const spoken = ids.map((id) => document.getElementById(id)?.textContent).join(" ");
    expect(spoken).toMatch(/Paused/);
  });

  it("shows no tag on a running entry", () => {
    show(rule({}));
    expect(screen.queryByText("Paused")).toBeNull();
  });
});
