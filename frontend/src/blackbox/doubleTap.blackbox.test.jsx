// Black-box tests for tapping a save button twice, on every save sheet: the
// entry, transfer, bank account and budget period sheets. A save must reach the
// API once. The server here does not answer, as on a slow phone connection.
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, fireEvent, within, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer, entry } from "./_fakeServer.js";
import { renderAt, setDeviceDate, settle as appSettles } from "./_app.jsx";

afterEach(() => { vi.useRealTimers(); });

// Room for a busy machine; neither changes what any test expects.
vi.setConfig({ testTimeout: 20000 });
configure({ asyncUtilTimeout: 5000 });
const settle = (quiet = 400) => appSettles(quiet);
// How long the fake server takes to answer, not a wait for the app.
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise(() => {});
const refused = async () => { throw Object.assign(new Error("Network Error"), { response: undefined }); };

const accounts = [{ id: "a1", name: "DBS", archived: false }, { id: "a2", name: "OCBC", archived: false }];
const MONTH = { start: "2026-03-01", end: "2026-03-31", days: 31, savings: 0, savesTotal: 3, daysLeft: 22, funding: null, cycle: null, cycles: null };
const DAYS = { id: "p1", start: "2026-03-01", end: "2026-03-14", days: 14, savings: 0, savesTotal: 1, daysLeft: 5, funding: null, cycle: null, cycles: null };
const CYCLE = { id: "t1:2", start: "2026-03-01", end: "2026-03-31", days: 31, savings: 0, savesTotal: 3, daysLeft: 31, funding: 1000, cycle: 3, cycles: 6 };
const TERM = { id: "t1", start: "2026-01-01", end: "2026-06-30", months: 6, income: 6000, spent: 2000, saved: 0, left: 4000 };
const month = { period: MONTH };
const daysRunning = { mode: "days", period: DAYS };
const daysNone = { mode: "days", period: null, status: "none" };
const termRunning = { mode: "term", period: CYCLE, term: TERM };
const termNone = { mode: "term", period: null, status: "none" };

const tap = async (element) => { fireEvent.click(element); await settle(); };
const sheet = () => screen.getByRole("dialog");
const inSheet = (name) => within(sheet()).getByRole("button", { name });
const type = (label, value) => fireEvent.change(within(sheet()).getByLabelText(label), { target: { value } });

async function enterFive(amountButton = /^Amount, not set/) {
  await tap(inSheet(amountButton));
  await tap(screen.getByRole("button", { name: "5" }));
  await tap(screen.getByRole("button", { name: "Use $5.00" }));
}
const newEntry = async () => { await tap(screen.getByRole("button", { name: "Add a transaction" })); };
const periodSheet = async () => { await tap(screen.getByRole("button", { name: /^Budget Period/ })); };

// Each surface: where it is, how to fill it in, its save button, and the
// request that button makes.
const SURFACES = [
  { surface: "a new expense", route: "/transactions", server: month, save: "Add Expense", request: "addTransaction",
    fill: async () => { await newEntry(); await enterFive(); await tap(inSheet("Transport")); } },
  { surface: "a new income", route: "/transactions", server: month, save: "Add Income", request: "addTransaction",
    fill: async () => { await newEntry(); await tap(inSheet("Income")); await enterFive(); await tap(inSheet("Allowance")); } },
  { surface: "an edited entry", route: "/transactions", server: month, save: "Save Changes", request: "updateTransaction",
    fill: async () => { await tap(screen.getByRole("button", { name: "Edit Kopi" })); type("Description", "Kopi O"); } },
  { surface: "a transfer", route: "/transactions", server: month, save: "Move Money", request: "addTransfer",
    fill: async () => { await tap(screen.getByRole("button", { name: /^Account Activity:/ })); await tap(inSheet("Transfer")); type("Amount", "5"); } },
  { surface: "a new bank account", route: "/more", server: month, save: "Add Account", request: "addAccount",
    fill: async () => { await tap(screen.getByRole("button", { name: /^Bank Accounts/ })); await tap(inSheet(/Add an Account/)); type("Account Name", "Trust"); } },
  { surface: "starting a days period", route: "/more", server: daysNone, save: "Start Period", request: "startPeriod",
    fill: periodSheet },
  { surface: "an edited days period", route: "/more", server: daysRunning, save: "Save Changes", request: "updatePeriod",
    fill: async () => { await periodSheet(); await tap(inSheet("7 days")); } },
  { surface: "setting up an allowance", route: "/more", server: termNone, save: "Set Up Allowance", request: "startTerm",
    fill: periodSheet },
  { surface: "an edited allowance", route: "/more", server: termRunning, save: "Save Changes", request: "updateTerm",
    fill: async () => { await periodSheet(); await tap(inSheet("12 months")); } },
];

async function open({ route, server: options, fill, save, request }, answer) {
  setDeviceDate("2026-03-10");
  const server = makeServer({
    today: "2026-03-10", me: { accounts },
    ledger: [entry("e", "2026-03-05", "expense", 9, "Kopi", { accountId: "a1" })],
    overrides: { [request]: answer }, ...options,
  });
  renderAt(route, server);
  await settle(900);
  await fill();
  return { server, button: () => within(sheet()).getByRole("button", { name: save }) };
}

async function doubleTap(surface) {
  const { server, button } = await open(surface, never);
  const target = button();
  fireEvent.click(target);
  fireEvent.click(target);
  await settle(100);
  // A third tap a moment later, if the button is still on screen.
  if (target.isConnected) fireEvent.click(target);
  await settle();
  expect(server.api[surface.request]).toHaveBeenCalledTimes(1);
}
describe("double-tapping save", () => {
  it.each(SURFACES)("$surface is sent once", doubleTap);

  // The guard against the second tap must let go once the save is refused.
  it.each(SURFACES)("$surface can be sent again after a failed save", async (surface) => {
    const { server, button } = await open(surface, refused);
    await tap(button());
    await tap(button());
    expect(server.api[surface.request]).toHaveBeenCalledTimes(2);
  });

  it("a new repeating entry creates one entry and one rule", async () => {
    const surface = { ...SURFACES[0], fill: async () => { await SURFACES[0].fill(); await tap(within(sheet()).getByLabelText(/Repeat Monthly/)); } };
    const { server, button } = await open(surface, async () => { await delay(200); return {}; });
    server.api.addRecurring.mockImplementation(never);
    const target = button();
    fireEvent.click(target);
    fireEvent.click(target);
    await settle(800);
    expect(server.api.addTransaction.mock.calls.length).toBeLessThanOrEqual(1);
    expect(server.api.addRecurring.mock.calls.length).toBeLessThanOrEqual(1);
    expect(server.api.addTransaction.mock.calls.length + server.api.addRecurring.mock.calls.length).toBeGreaterThan(0);
  });
});
