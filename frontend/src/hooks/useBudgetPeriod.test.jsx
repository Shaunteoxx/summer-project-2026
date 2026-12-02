// The word screens use for the budget window. Until the period is known it has
// to be the one that's true in every mode: "month" would name a month for a
// days account (ticket 54, the rule of ticket 09).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const fetchPeriod = vi.fn();
vi.mock("@/api/endpoints", () => ({ fetchPeriod: (...a) => fetchPeriod(...a) }));
const takeEarly = vi.fn();
vi.mock("@/lib/earlyLoad", () => ({ takeEarly: (...a) => takeEarly(...a) }));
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

// Ticket 59: the app starts the period request before the account is known.
describe("a period requested before the account loaded", () => {
  function Mode() {
    const { mode, failed } = useBudgetPeriod();
    return <p>{failed ? `failed:${failed}` : mode}</p>;
  }
  const showMode = () =>
    render(
      <BudgetPeriodProvider>
        <Mode />
      </BudgetPeriodProvider>
    );

  it("uses that answer instead of asking again", async () => {
    takeEarly.mockImplementation((name) =>
      name === "period" ? Promise.resolve({ mode: "days", status: "active", current: null }) : null
    );
    showMode();
    expect(await screen.findByText("days")).toBeInTheDocument();
    expect(fetchPeriod).not.toHaveBeenCalled();
  });

  it.each([
    [429, "failed:busy"],
    [500, "failed:failed"],
  ])("reads a %i from it as it would from its own request", async (status, text) => {
    takeEarly.mockImplementationOnce(() => Promise.reject({ response: { status } }));
    showMode();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("asks the server itself when nothing was started early", async () => {
    takeEarly.mockReturnValue(null);
    fetchPeriod.mockResolvedValue({ mode: "term", status: "active", current: null });
    showMode();
    expect(await screen.findByText("term")).toBeInTheDocument();
  });
});
