// Bank Accounts: where focus goes when an inner view opens and closes (S2).
import { describe, it, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    accounts: [{ id: "a1", name: "DBS", color: "#123456", archived: false }],
    addAccount: vi.fn(),
    updateAccount: vi.fn(),
    removeAccount: vi.fn(),
  }),
}));

import AccountsSheet from "@/components/AccountsSheet";

const settle = () => act(async () => { await new Promise((r) => requestAnimationFrame(r)); });

describe("Bank Accounts' explanation", () => {
  it("is ADR 0036's wording", () => {
    render(<AccountsSheet open onClose={() => {}} />);
    expect(
      screen.getByText(
        "Tag entries with the account they used. Your budget still covers everything together."
      )
    ).toBeInTheDocument();
  });
});

describe("focus across Bank Accounts' inner views", () => {
  it("Remove DBS moves focus to the confirm, and Keep returns it to the bin", async () => {
    const user = userEvent.setup();
    render(<AccountsSheet open onClose={() => {}} />);
    await settle();
    await user.click(screen.getByRole("button", { name: "Remove DBS" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Yes, remove DBS" }));
    await user.click(screen.getByRole("button", { name: "Keep DBS" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove DBS" }));
  });

  it("Add an Account focuses the new form, and Cancel returns to the button", async () => {
    const user = userEvent.setup();
    render(<AccountsSheet open onClose={() => {}} />);
    await settle();
    await user.click(screen.getByRole("button", { name: /Add an Account/ }));
    await settle();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Add an Account/ }));
  });
});
