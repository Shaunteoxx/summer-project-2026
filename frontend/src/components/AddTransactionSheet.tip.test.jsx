// Ticket 96: dismissing the new-entry sheet's tip must leave focus in the
// sheet. The real sheet under the real tour engine, with the one thing jsdom
// lacks that matters here: a browser refuses focus() inside an inert subtree.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import AddTransactionSheet from "@/components/AddTransactionSheet";
import { TourProvider } from "@/tour/TourProvider";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/api/endpoints", async (original) => ({
  ...(await original()),
  markTours: vi.fn(() => Promise.resolve({})),
}));
const user = { id: "u1", username: "sam", tours: [], toursOff: false };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user }) }));
vi.mock("@/hooks/useBudgetPeriod", () => ({
  useBudgetPeriod: () => ({ noun: "month", mode: "month" }),
}));
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [], addRule: vi.fn() }) }));
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    active: [],
    hasAccounts: false,
    getAccount: () => undefined,
    defaultAccountId: () => "",
  }),
}));
vi.mock("@/hooks/useCategories", () => ({
  useCategories: () => ({ categoriesByType: { expense: [], income: [] }, getCategory: () => undefined }),
}));

const realFocus = HTMLElement.prototype.focus;
let root;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function focus(options) {
    if (!this.closest("[inert]")) realFocus.call(this, options);
  });
  // jsdom lays nothing out; the tip needs a target with a box.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box() {
    const size = this.hasAttribute("data-tour") ? 50 : 0;
    return { top: 0, left: 0, right: size, bottom: size, width: size, height: size, x: 0, y: 0 };
  });
  // The tour makes #root inert, and the sheet lives inside it.
  root = document.body.appendChild(document.createElement("div"));
  root.id = "root";
});

afterEach(() => {
  cleanup();
  root.remove();
  vi.restoreAllMocks();
});

const openWithTip = async ({ startDelay = 50, beforeTip } = {}) => {
  render(
    <MemoryRouter>
      <TourProvider startDelay={startDelay}>
        <AddTransactionSheet type="expense" onClose={vi.fn()} />
      </TourProvider>
    </MemoryRouter>,
    { container: root }
  );
  const sheet = screen.getByRole("dialog", { name: "New Entry" });
  const close = screen.getByRole("button", { name: "Close dialog" });
  await waitFor(() => expect(close).toHaveFocus());
  beforeTip?.();
  await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toHaveFocus(), {
    timeout: 2000,
  });
  return { sheet, close };
};

const tipGone = () => waitFor(() => expect(document.querySelector("[data-tour-card]")).toBeNull());

describe("dismissing the new-entry sheet's tip", () => {
  it.each([
    ["Done", (u) => u.click(screen.getByRole("button", { name: "Done" }))],
    ["Escape", (u) => u.keyboard("{Escape}")],
  ])("by %s puts focus back where it was in the sheet", async (_, dismiss) => {
    const { close } = await openWithTip();

    await dismiss(userEvent.setup());
    await tipGone();

    expect(close).toHaveFocus();
  });

  it("focuses the sheet itself when nothing in it had focus", async () => {
    const { sheet } = await openWithTip({
      startDelay: 200,
      beforeTip: () => document.activeElement.blur(),
    });

    await userEvent.setup().click(screen.getByRole("button", { name: "Done" }));
    await tipGone();

    expect(sheet).toHaveFocus();
  });
});
