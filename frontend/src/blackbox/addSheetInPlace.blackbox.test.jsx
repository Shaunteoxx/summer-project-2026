// Black-box tests for ticket 27 (ADR 0045 item 3): the add sheet opens over
// whatever page you're on, and after saving you stay there with that page's
// numbers refreshed. The real app is mounted with only the network and the
// clock replaced.
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, fireEvent, within, waitFor, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer, entry } from "./_fakeServer.js";
import { renderAt, setDeviceDate, pageText, settle } from "./_app.jsx";

afterEach(() => { vi.useRealTimers(); });
vi.setConfig({ testTimeout: 30000 });
configure({ asyncUtilTimeout: 5000 });

const TODAY = "2026-11-16";
const NOV = { start: "2026-11-01", end: "2026-11-30", days: 30, savings: 0, savesTotal: 5, daysLeft: 15, funding: null, cycle: null, cycles: null };

/**
 * A server that remembers what it's sent: an added entry joins the ledger, and
 * the home figures are worked out from the ledger each time they're asked for.
 */
function liveServer({ ledger = [entry("a", "2026-11-01", "income", 500, "Pay")], overrides = {} } = {}) {
  const rows = [...ledger];
  const sum = (type) => rows.filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);
  const server = makeServer({
    today: TODAY,
    mode: "month",
    period: NOV,
    ledger: rows,
    overrides: {
      fetchHomeStats: async () => {
        const periodIncome = sum("income");
        const periodExpenses = sum("expense");
        return { username: "shaunteo", newUser: rows.length === 0, emptyThisPeriod: false, mode: "month", status: "active", period: NOV, periodIncome, periodFunding: null, periodExpenses, periodSavings: 0, leftToSpend: periodIncome - periodExpenses, percentageSaved: 0 };
      },
      addTransaction: async (payload) => {
        const row = entry(`n${rows.length}`, payload.date, payload.type, payload.amount, payload.description, { category: payload.category });
        rows.push(row);
        return row;
      },
      ...overrides,
    },
  });
  return server;
}

const open = async (route, server) => {
  setDeviceDate(TODAY);
  renderAt(route, server);
  await settle(900);
  return server;
};

const tap = async (element) => { fireEvent.click(element); await settle(500); };
const inDialog = () => within(screen.getByRole("dialog"));
const currentTab = () => document.querySelector('nav [aria-current="page"]')?.textContent?.trim();
const onTransactionsPage = () => screen.queryByRole("heading", { level: 1, name: "Transactions" }) !== null;

const logExpense = async ({ amount = "4", description = "Chicken rice", category = "Transport" } = {}) => {
  await tap(inDialog().getByRole("button", { name: category }));
  fireEvent.change(inDialog().getByLabelText(/^Description/, { selector: "input, textarea" }), { target: { value: description } });
  await tap(inDialog().getByRole("button", { name: /^Amount,/ }));
  for (const key of amount) fireEvent.click(inDialog().getByRole("button", { name: key }));
  await settle(200);
  await tap(inDialog().getByRole("button", { name: /^Use\b/ }));
  await tap(inDialog().getByRole("button", { name: "Add Expense" }));
};

describe("the add sheet opens over the current page (ADR 0045 item 3)", () => {
  it("from Home, the + opens the sheet and Home stays the page", async () => {
    await open("/", liveServer());
    expect(currentTab()).toBe("Home");
    await tap(screen.getByRole("button", { name: "Add a transaction" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(currentTab()).toBe("Home");
    expect(onTransactionsPage()).toBe(false);
  });

  it("saving from Home keeps you on Home, and Home's numbers include the new entry", async () => {
    const server = await open("/", liveServer());
    expect(pageText()).toContain("500.00");
    await tap(screen.getByRole("button", { name: "Add a transaction" }));
    await logExpense({ amount: "4", description: "Chicken rice" });
    await settle(900);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(server.api.addTransaction).toHaveBeenCalledTimes(1);
    expect(currentTab()).toBe("Home");
    expect(onTransactionsPage()).toBe(false);
    await waitFor(() => expect(pageText()).toContain("Chicken rice"));
    await waitFor(() => expect(pageText()).toContain("496.00"));
  });

  it("dismissing the sheet leaves you where you were", async () => {
    await open("/tracker", liveServer());
    await tap(screen.getByRole("button", { name: "Add a transaction" }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await settle(600);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(currentTab()).toBe("Tracker");
  });

  it("a failed save on Home reopens the sheet there, with the reason", async () => {
    const server = liveServer({ overrides: { addTransaction: async () => { throw { response: { status: 500, data: { message: "Server is having a moment." } } }; } } });
    await open("/", server);
    await tap(screen.getByRole("button", { name: "Add a transaction" }));
    await logExpense();
    await settle(900);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(inDialog().getByText("Server is having a moment.")).toBeInTheDocument();
    expect(currentTab()).toBe("Home");
  });

  it("the write limit (429) still shows its message", async () => {
    const message = "You've hit today's limit for new entries. Try again tomorrow.";
    const server = liveServer({ overrides: { addTransaction: async () => { throw { response: { status: 429, data: { message } } }; } } });
    await open("/", server);
    await tap(screen.getByRole("button", { name: "Add a transaction" }));
    await logExpense();
    await settle(900);
    expect(pageText()).toContain(message);
    expect(currentTab()).toBe("Home");
  });
});

describe("income shortcuts open the sheet on the income side, in place", () => {
  const empty = () => liveServer({ ledger: [] });
  it.each([
    ["Home", "/", "Add Your First Entry", empty],
    ["Tracker", "/tracker", "Add Your First Entry", empty],
    ["Stats", "/stats", "Add Your First Entry", empty],
    ["Plan", "/plan", "Add Your First Entry", empty],
  ])("on %s", async (tab, route, label, make) => {
    await open(route, make());
    const before = currentTab();
    await tap(screen.getAllByRole("button", { name: label }).find((b) => !b.closest('[role="dialog"]')));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // The sheet's own type toggle sits on Income.
    const income = inDialog().getAllByRole("button", { name: "Income" })[0];
    expect(["aria-pressed", "aria-selected", "aria-checked"].some((a) => income.getAttribute(a) === "true")).toBe(true);
    expect(currentTab()).toBe(before);
    expect(onTransactionsPage()).toBe(false);
  });
});

describe("Transactions uses the same sheet", () => {
  it("the + on Transactions opens it there, and the new row lands in the ledger", async () => {
    await open("/transactions", liveServer());
    await tap(screen.getByRole("button", { name: "Add a transaction" }));
    await logExpense({ description: "Kaya toast" });
    await settle(900);
    expect(currentTab()).toBe("Transactions");
    expect(screen.getByText("Kaya toast")).toBeInTheDocument();
  });
});
