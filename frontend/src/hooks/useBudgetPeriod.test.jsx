// The word screens use for the budget window. Until the period is known it has
// to be the one that's true in every mode: "month" would name a month for a
// days account (ticket 54, the rule of ticket 09).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const fetchPeriod = vi.fn();
vi.mock("@/api/endpoints", () => ({ fetchPeriod: (...a) => fetchPeriod(...a) }));
const user = { username: "sam" };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user }) }));

import { BudgetPeriodProvider, useBudgetPeriod } from "@/hooks/useBudgetPeriod";

function Noun() {
  return <p>this {useBudgetPeriod().noun}</p>;
}
const show = () =>
  render(
    <BudgetPeriodProvider>
      <Noun />
    </BudgetPeriodProvider>
  );

beforeEach(() => {
  fetchPeriod.mockReset();
});

describe("the window's noun", () => {
  it("is 'period' while the period is loading", () => {
    fetchPeriod.mockReturnValue(new Promise(() => {}));
    show();
    expect(screen.getByText("this period")).toBeInTheDocument();
  });

  it("is 'period' after the period failed to load", async () => {
    const failure = Promise.reject(new Error("offline"));
    fetchPeriod.mockReturnValue(failure);
    show();
    await failure.catch(() => {});
    expect(await screen.findByText("this period")).toBeInTheDocument();
  });

  it.each([
    ["month", "this month"],
    ["term", "this month"],
    ["days", "this period"],
  ])("follows the mode once loaded: %s", async (mode, words) => {
    fetchPeriod.mockResolvedValue({ mode, status: "active", current: null });
    show();
    expect(await screen.findByText(words)).toBeInTheDocument();
  });
});

// Ticket 66: a rate limit isn't a connection problem, so screens need to know.
describe("why the period failed", () => {
  function Why() {
    return <p>{useBudgetPeriod().failed || "none"}</p>;
  }

  it.each([
    [429, "busy"],
    [500, "failed"],
  ])("a %i reads as %s", async (status, reason) => {
    fetchPeriod.mockRejectedValue({ response: { status } });
    render(
      <BudgetPeriodProvider>
        <Why />
      </BudgetPeriodProvider>
    );
    expect(await screen.findByText(reason)).toBeInTheDocument();
  });
});
