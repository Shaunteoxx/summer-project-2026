// Black-box tests for the UI review's Transactions work: the ledger's filter bar
// and rows (ticket 04, ADR 0013), the Account Activity row (ticket 05), the
// entry sheet (tickets 13, 14, ADRs 0018, 0020) and the amount keypad (ticket
// 15, ADR 0010). Written from .scratch/blackbox/ui-review/contract.md (R20–R36)
// and the docs it cites; the real app is mounted with only the network and the
// clock replaced. Each expectation is something a user would see or tap.
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, fireEvent, within, waitFor, cleanup, configure } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer, entry } from "./_fakeServer.js";
import { renderAt, setDeviceDate, pageText, settle as appSettles } from "./_app.jsx";
import { holder } from "./_holder.js";

afterEach(() => { vi.useRealTimers(); });

// Room for a busy machine; neither changes what any test expects.
vi.setConfig({ testTimeout: 30000 });
configure({ asyncUtilTimeout: 5000 });
const settle = (quiet = 400) => appSettles(quiet);
const never = () => new Promise(() => {});
const failed = async () => { throw Object.assign(new Error("Network Error"), { response: undefined }); };

// ── fixtures ────────────────────────────────────────────────────────────

const TODAY = "2026-03-10";
const MONTH = { start: "2026-03-01", end: "2026-03-31", days: 31, savings: 0, savesTotal: 3, daysLeft: 22, funding: null, cycle: null, cycles: null };
const DBS = { id: "a1", name: "DBS", color: "#aabbcc", archived: false };
const OCBC = { id: "a2", name: "OCBC", color: "#bbccdd", archived: false };
const accounts = [DBS, OCBC];
const ledger = [
  entry("a", "2026-03-01", "income", 900, "Allowance", { accountId: "a1" }),
  entry("b", "2026-03-05", "expense", 90, "Shoes", { category: "Shopping", accountId: "a2" }),
  entry("c", "2026-03-09", "expense", 6, "Kopi", { accountId: "a1" }),
  entry("z", "2026-02-27", "expense", 15, "Last month's lunch"),
];
const move = { _id: "m1", date: "2026-03-06T00:00:00.000Z", from: "a2", to: "a1", amount: 50 };

// GET /api/accounts/totals as the API reports it: per account, what came in and
// went out; the card folds income + transfers in into In, spent + transfers out
// into Out.
const line = (account, over = {}) => ({ ...account, income: 0, spent: 0, transfersIn: 0, transfersOut: 0, ...over });
const totals = (lines, { period = MONTH, funding = null, fundedBy = [] } = {}) => {
  const income = lines.reduce((s, a) => s + a.income, 0);
  const spent = lines.reduce((s, a) => s + a.spent, 0);
  return {
    period: { start: period.start, end: period.end, savings: 0, funding, fundedBy },
    accounts: lines,
    totals: { income, spent, funding, net: income - spent, reserved: 0, leftToSpend: (funding ?? income) - spent },
  };
};
// The contract's own example: "2 accounts · +$1,450.00 · −$574.07".
const twoAccountTotals = totals([line(DBS, { income: 1450, spent: 500 }), line(OCBC, { spent: 74.07 })]);

const open = async (route = "/transactions", options = {}, today = TODAY) => {
  setDeviceDate(today);
  const server = makeServer({ today, mode: "month", period: MONTH, ledger, ...options });
  renderAt(route, server);
  await settle(900);
  return server;
};
const withAccounts = (extra = {}, overrides = {}) => ({
  me: { accounts },
  ...extra,
  overrides: { fetchAccountTotals: twoAccountTotals, ...overrides },
});

// ── driving the page ────────────────────────────────────────────────────

const tap = async (element) => { fireEvent.click(element); await settle(); };
const dialog = () => screen.getByRole("dialog");
const inDialog = () => within(dialog());
const isOff = (button) => button.disabled || button.getAttribute("aria-disabled") === "true";
const isSelected = (el) => ["aria-pressed", "aria-selected", "aria-checked"].some((a) => el.getAttribute(a) === "true");
const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const search = () => screen.getByLabelText("Search transactions");
// The type pills, not the entry sheet's own Expense / Income toggle.
const pill = (name) => screen.getAllByRole("button", { name }).find((b) => !b.closest('[role="dialog"]'));
const accountRow = () => screen.getByRole("button", { name: /accounts? ·/ });
const queryAccountRow = () => screen.queryByRole("button", { name: /accounts? ·/ });

const newEntry = async () => { await tap(screen.getByRole("button", { name: "Add a transaction" })); };
const amountField = () => inDialog().getByRole("button", { name: /^Amount,/ });
const description = () => inDialog().getByLabelText(/^Description/, { selector: "input, textarea" });
const dateInput = () => inDialog().getByLabelText(/^Date/, { selector: "input" });
const submit = () => inDialog().getByRole("button", { name: /^(Enter an Amount|Add Expense|Add Income|Save)/ });

// The keypad's keys, by the names its buttons carry.
const KEY = { C: "Clear", "+": "Plus", "-": "Minus", "*": "Multiply", "/": "Divide", "=": "Equals", ".": "Decimal point" };
const openKeypad = async () => { await tap(amountField()); };
const press = async (keys) => {
  for (const key of keys) fireEvent.click(inDialog().getByRole("button", { name: KEY[key] ?? key }));
  await settle(200);
};
const keypadUseButton = () => inDialog().getByRole("button", { name: /^Use\b/ });
// The keypad's ✕ (the only way out besides Use, R35).
const keypadClose = () => inDialog().queryByRole("button", { name: "Back to form" }) ?? inDialog().getByRole("button", { name: /^Close/ });
const enterAmount = async (keys) => {
  await openKeypad();
  await press(keys);
  await tap(keypadUseButton());
};
const pickDate = async (value) => { fireEvent.change(dateInput(), { target: { value } }); await settle(200); };
// A label element whose whole visible text is `text`.
const labelReading = (text) => [...dialog().querySelectorAll("label")].find((l) => l.textContent.replace(/\s+/g, " ").trim() === text);

// ── ledger: the filter bar and rows (R20–R23) ───────────────────────────

describe("ledger: the filter bar (R20, R21)", () => {
  it("the search field shows the placeholder Search and is still named Search transactions", async () => {
    await open();
    const field = screen.getByRole("searchbox", { name: "Search transactions" });
    expect(field).toHaveAttribute("placeholder", "Search");
    expect(field).toHaveAccessibleName("Search transactions");
  });

  it("the All / Expenses / Income pills keep their labels, and only the tapped one is selected", async () => {
    await open();
    const selected = () => ["All", "Expenses", "Income"].filter((name) => isSelected(pill(name)));
    expect(selected()).toEqual(["All"]);

    await tap(pill("Expenses"));
    expect(selected()).toEqual(["Expenses"]);
    expect(screen.getByText("Kopi")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit Allowance" })).not.toBeInTheDocument();

    await tap(pill("Income"));
    expect(selected()).toEqual(["Income"]);
    expect(screen.queryByText("Kopi")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Allowance" })).toBeInTheDocument();

    await tap(pill("All"));
    expect(selected()).toEqual(["All"]);
    expect(screen.getByText("Kopi")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Allowance" })).toBeInTheDocument();
  });

  // Catalog, hostile input: characters a regex would choke on, and a huge query.
  it.each([["("], ["[*+?"], ["\\"], ["x".repeat(5000)]])("a search for %j shows no matches rather than breaking the page", async (query) => {
    await open();
    fireEvent.change(search(), { target: { value: query } });
    await settle(300);
    expect(screen.getByRole("heading", { name: "Transactions" })).toBeInTheDocument();
    expect(search()).toHaveValue(query);
    expect(screen.queryByText("Kopi")).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/Something went wrong|NaN|undefined/);
  });
});

describe("ledger: deleting rows (R22, ADR 0013)", () => {
  it("deleting an entry takes it out, offers Undo, and Undo puts it back unsent", async () => {
    const server = await open();
    await tap(screen.getByRole("button", { name: "Delete Kopi" }));
    expect(screen.queryByText("Kopi")).not.toBeInTheDocument();
    const undo = screen.getByRole("button", { name: "Undo" });

    await tap(undo);
    expect(screen.getByText("Kopi")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Kopi" })).toBeInTheDocument();
    expect(server.api.removeTransaction).not.toHaveBeenCalled();
  });

  it("the undo toast holds the delete back for 10 seconds, then sends it", async () => {
    const server = await open();
    await tap(screen.getByRole("button", { name: "Delete Kopi" }));
    await new Promise((resolve) => setTimeout(resolve, 9000));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(server.api.removeTransaction).not.toHaveBeenCalled();
    await waitFor(() => expect(server.api.removeTransaction).toHaveBeenCalledWith("c"), { timeout: 4000 });
    expect(server.api.removeTransaction).toHaveBeenCalledTimes(1);
  }, 40000);

  it("every entry row and transfer row has its own delete button", async () => {
    await open("/transactions", withAccounts({}, { fetchTransfers: [move] }));
    for (const name of ["Kopi", "Shoes", "Allowance"]) {
      expect(screen.getByRole("button", { name: `Delete ${name}` })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: /^Delete transfer/ })).toBeInTheDocument();
  });

  // GUESS: ADR 0013 says "Deleting still shows the 10-second undo toast" for
  // entry and transfer rows alike; ticket 04 says "deleting a transfer row (undo
  // toast unchanged)", which could instead mean a transfer keeps whatever toast
  // it had before. Read here as: a transfer gets the same Undo.
  it.fails("deleting a transfer takes it out, offers Undo, and Undo puts it back", async () => {
    const server = await open("/transactions", withAccounts({}, { fetchTransfers: [move] }));
    expect(screen.getByText("$50.00")).toBeInTheDocument();
    await tap(screen.getByRole("button", { name: /^Delete transfer/ }));
    expect(screen.queryByText("$50.00")).not.toBeInTheDocument();

    await tap(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("$50.00")).toBeInTheDocument();
    // Undone means the server still has it, either never told or told to put it back.
    expect(server.api.removeTransfer.mock.calls.length === 0 || server.api.addTransfer.mock.calls.length > 0).toBe(true);
  });

  it("a row still being saved can't be deleted", async () => {
    const server = await open("/transactions", { overrides: { addTransaction: never } });
    await newEntry();
    await tap(inDialog().getByRole("button", { name: "Transport" }));
    fireEvent.change(description(), { target: { value: "Chicken rice" } });
    await enterAmount("4");
    await tap(inDialog().getByRole("button", { name: "Add Expense" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Chicken rice")).toBeInTheDocument();

    const undos = screen.queryAllByRole("button", { name: "Undo" }).length;
    const bin = screen.queryByRole("button", { name: "Delete Chicken rice" });
    if (bin) await tap(bin);
    expect(screen.getByText("Chicken rice")).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Undo" })).toHaveLength(undos);
    expect(server.api.removeTransaction).not.toHaveBeenCalled();
  });
});

describe("ledger: when there is nothing to list (R23)", () => {
  it("a new user's empty ledger invites the first entry", async () => {
    await open("/transactions", { ledger: [] });
    expect(pageText()).toMatch(/Nothing Logged Yet/);
    await tap(screen.getByRole("button", { name: /Add Your First Entry/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(inDialog().getByRole("button", { name: "Amount, not set. Opens calculator." })).toBeInTheDocument();
  });

  it("a ledger empty for this month only doesn't greet you as new", async () => {
    // Entries last month, none this month: "empty this period" (GLOSSARY).
    await open("/transactions", { ledger: [entry("z", "2026-02-27", "expense", 15, "Last month's lunch")] });
    expect(screen.queryByText("Last month's lunch")).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/Nothing Logged Yet/i);
    expect(pageText()).not.toMatch(/Add Your First Entry/i);
    // GUESS: the empty line names this period ("… this month …"), as term mode's does ("Nothing logged this cycle yet.").
    expect(pageText()).toMatch(/(nothing|no (entries|transactions))[^.]*this month/i);
  });

  it("a search with no matches says so, keeps the search, and isn't an empty ledger", async () => {
    await open();
    fireEvent.change(search(), { target: { value: "zzzz" } });
    await settle(300);
    for (const name of ["Kopi", "Shoes", "Allowance"]) expect(screen.queryByText(name)).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/Nothing Logged Yet|Add Your First Entry/i);
    expect(search()).toHaveValue("zzzz");
    // GUESS: the line says nothing matches and quotes what was searched for.
    expect(pageText()).toMatch(/match[^.]*zzzz/i);

    fireEvent.change(search(), { target: { value: "" } });
    await settle(300);
    expect(screen.getByText("Kopi")).toBeInTheDocument();
  });
});

// ── Account Activity (R24–R27) ──────────────────────────────────────────

describe("account activity: the collapsed row (R24, R25)", () => {
  it("reads the count, the money in and the money out", async () => {
    await open("/transactions", withAccounts());
    expect(accountRow()).toHaveTextContent("2 accounts · +$1,450.00 · −$574.07");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("sits in the order title, search, type pills, account row, list", async () => {
    await open("/transactions", withAccounts());
    const order = [
      screen.getByRole("heading", { name: "Transactions" }),
      search(),
      pill("All"),
      accountRow(),
      screen.getByRole("button", { name: "Edit Kopi" }),
    ];
    for (let i = 1; i < order.length; i++) expect(follows(order[i - 1], order[i]), `item ${i} out of order`).toBe(true);
  });

  it("one account reads '1 account'", async () => {
    await open("/transactions", withAccounts({ me: { accounts: [DBS] } }, { fetchAccountTotals: totals([line(DBS, { income: 1450, spent: 500 })]) }));
    expect(accountRow()).toHaveTextContent("1 account · +$1,450.00 · −$500.00");
    expect(accountRow()).not.toHaveTextContent(/1 accounts/);
  });

  it("with no accounts there is no row", async () => {
    await open();
    expect(queryAccountRow()).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/Account Activity|0 accounts/i);
    expect(screen.getByText("Kopi")).toBeInTheDocument();
  });

  it("a huge total keeps the whole count and the whole figure", async () => {
    await open("/transactions", withAccounts({}, { fetchAccountTotals: totals([line(DBS, { income: 1234567.89 }), line(OCBC, { spent: 74.07 })]) }));
    expect(accountRow()).toHaveTextContent("2 accounts · +$1,234,567.89 · −$74.07");
  });
});

describe("account activity: the sheet (R24, R27)", () => {
  it("tapping the row opens the full card, with Transfer, in a sheet", async () => {
    await open("/transactions", withAccounts());
    await tap(accountRow());
    const sheet = dialog();
    expect(within(sheet).getByText("DBS")).toBeInTheDocument();
    expect(within(sheet).getByText("OCBC")).toBeInTheDocument();
    expect(sheet).toHaveTextContent("$1,450.00");
    expect(sheet).toHaveTextContent("$74.07");
    expect(within(sheet).getByRole("button", { name: "Transfer" })).toBeInTheDocument();
  });

  // GUESS: the sheet keeps the card's name, "Account Activity" (README).
  it("the sheet is named Account Activity", async () => {
    await open("/transactions", withAccounts());
    await tap(accountRow());
    expect(screen.getByRole("dialog", { name: "Account Activity" })).toBeInTheDocument();
  });

  it("Transfer in the sheet opens Move Money", async () => {
    await open("/transactions", withAccounts());
    await tap(accountRow());
    await tap(inDialog().getByRole("button", { name: "Transfer" }));
    const sheets = screen.getAllByRole("dialog");
    expect(sheets.some((s) => within(s).queryByRole("button", { name: "Move Money" }))).toBe(true);
  });
});

describe("account activity: filtering by account (R27)", () => {
  // The filter's new home is the activity sheet or an icon in the search field
  // (ticket 05: "pick one"). Use whichever the page has.
  const filterBy = async (name) => {
    const icon = screen.queryByRole("button", { name: /^Filter(ing)? by/i });
    await tap(icon ?? accountRow());
    await tap(inDialog().getByRole("button", { name }));
    const left = screen.queryByRole("dialog");
    if (left) await tap(within(left).getByRole("button", { name: /^Close/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  };
  // Where a name shows on the page, outside the ledger rows and any sheet.
  const shownOutsideRows = (name) => [...document.body.querySelectorAll("*")].filter((el) =>
    !el.closest('[role="dialog"]') && !el.closest("li") &&
    !/^(Edit|Delete) /.test(el.closest("button")?.getAttribute("aria-label") ?? "") &&
    [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.includes(name)));

  it("filtering by one account narrows the list to its entries", async () => {
    await open("/transactions", withAccounts());
    await filterBy("DBS");
    expect(screen.getByText("Kopi")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Allowance" })).toBeInTheDocument();
    expect(screen.queryByText("Shoes")).not.toBeInTheDocument();
  });

  it("an active account filter is visible from the page once the sheet is closed", async () => {
    await open("/transactions", withAccounts());
    expect(shownOutsideRows("OCBC")).toHaveLength(0);
    await filterBy("OCBC");
    expect(screen.getByText("Shoes")).toBeInTheDocument();
    expect(screen.queryByText("Kopi")).not.toBeInTheDocument();
    expect(shownOutsideRows("OCBC").length, pageText()).toBeGreaterThan(0);
  });
});

describe("account activity: term mode never shows funding as money in (R26)", () => {
  const CYCLE = { id: "t1:3", start: "2026-03-01", end: "2026-03-31", days: 31, savings: 0, savesTotal: 3, daysLeft: 22, funding: 1000, cycle: 3, cycles: 6 };
  const TERM = { id: "t1", start: "2026-01-01", end: "2026-06-30", months: 6, income: 6000, spent: 448, saved: 0, left: 5552 };
  const termLedger = [entry("a", "2026-01-01", "income", 6000, "Allowance for the term", { accountId: "a1" }), entry("k", "2026-03-05", "expense", 448, "Rent", { accountId: "a1" })];
  const term = (lines) => withAccounts(
    { mode: "term", period: CYCLE, term: TERM, ledger: termLedger, home: { periodIncome: 0, periodFunding: 1000 } },
    { fetchAccountTotals: totals(lines, { period: CYCLE, funding: 1000, fundedBy: ["Allowance"] }) },
  );
  const totalLine = () => within(dialog()).getByText("Total").closest("li, tr, div");

  it("a month funded by the allowance shows no In figure for it, on the row or in the sheet", async () => {
    await open("/transactions", term([line(DBS, { spent: 448 }), line(OCBC)]));
    expect(accountRow()).toHaveTextContent("2 accounts");
    expect(accountRow()).toHaveTextContent("−$448.00");
    expect(accountRow()).not.toHaveTextContent(/1,000/);
    await tap(accountRow());
    expect(totalLine()).not.toHaveTextContent(/1,000/);
  });

  it("in the month the lump sum lands, In is the account's income alone", async () => {
    await open("/transactions", term([line(DBS, { income: 6000, spent: 448 }), line(OCBC)]));
    expect(accountRow()).toHaveTextContent("+$6,000.00");
    expect(accountRow()).not.toHaveTextContent(/7,000/);
    await tap(accountRow());
    expect(totalLine()).toHaveTextContent("$6,000.00");
    expect(totalLine()).not.toHaveTextContent(/7,000/);
  });
});

describe("account activity: loading and failure (R27)", () => {
  // Elements between the type pills and the first ledger row, in page order.
  const betweenPillsAndList = () => {
    const first = pill("Income").closest('[role="group"]') ?? pill("Income");
    const last = screen.getByRole("button", { name: "Edit Kopi" });
    return [...document.body.querySelectorAll("*")].filter((el) =>
      follows(first, el) && !first.contains(el) && follows(el, last) && !el.contains(last)).length;
  };

  it("while the totals load, the row's place is held, so nothing jumps when it arrives", async () => {
    await open();
    const withoutRow = betweenPillsAndList();
    cleanup();

    let answer;
    await open("/transactions", withAccounts({}, { fetchAccountTotals: () => new Promise((resolve) => { answer = resolve; }) }));
    expect(screen.getByText("Kopi")).toBeInTheDocument();
    expect(pageText()).not.toMatch(/0 accounts|NaN/);
    expect(betweenPillsAndList(), "nothing holds the row's place while it loads").toBeGreaterThan(withoutRow);

    answer(twoAccountTotals);
    await settle();
    expect(accountRow()).toHaveTextContent("2 accounts · +$1,450.00 · −$574.07");
  });

  it("when the totals request fails, the ledger still shows and the row makes up no figures", async () => {
    await open("/transactions", withAccounts({}, { fetchAccountTotals: failed }));
    expect(screen.getByText("Kopi")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Couldn't Load Transactions" })).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/NaN|undefined|Infinity/);
    // GUESS: a failed load never shows as "nothing moved" (a row of $0.00s).
    const row = queryAccountRow();
    if (row) expect(row).not.toHaveTextContent(/\$0\.00/);
  });
});

// ── the entry sheet (R28–R34) ───────────────────────────────────────────

describe("entry sheet: the submit button (R29)", () => {
  it("with no amount it reads Enter an Amount and is off", async () => {
    await open();
    await newEntry();
    const button = inDialog().getByRole("button", { name: "Enter an Amount" });
    expect(isOff(button)).toBe(true);
    expect(inDialog().queryByRole("button", { name: "Add Expense" })).not.toBeInTheDocument();
  });

  it("with an expense amount it reads Add Expense and is on", async () => {
    await open();
    await newEntry();
    await enterAmount("12");
    const button = inDialog().getByRole("button", { name: "Add Expense" });
    expect(isOff(button)).toBe(false);
    expect(inDialog().queryByRole("button", { name: "Enter an Amount" })).not.toBeInTheDocument();
  });

  it("with an income amount it reads Add Income and is on", async () => {
    await open();
    await newEntry();
    await tap(inDialog().getByRole("button", { name: "Income" }));
    await enterAmount("12");
    expect(isOff(inDialog().getByRole("button", { name: "Add Income" }))).toBe(false);
  });

  // GUESS: the label follows the type when it is switched after the amount is in.
  it.fails("switching to Income after the amount is in relabels it Add Income", async () => {
    await open();
    await newEntry();
    await enterAmount("12");
    await tap(inDialog().getByRole("button", { name: "Income" }));
    expect(isOff(inDialog().getByRole("button", { name: "Add Income" }))).toBe(false);
  });

  // GUESS: "after clearing the amount" read as starting the entry again: the
  // keypad can't set an empty amount (Use is off with nothing), so the way an
  // amount goes away is closing the sheet and opening a new entry.
  it("after the amount is cleared it asks for one again", async () => {
    await open();
    await newEntry();
    await enterAmount("12");
    await tap(inDialog().getByRole("button", { name: /^Close/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await newEntry();
    expect(inDialog().getByRole("button", { name: "Amount, not set. Opens calculator." })).toBeInTheDocument();
    expect(isOff(inDialog().getByRole("button", { name: "Enter an Amount" }))).toBe(true);
  });

  it("tapping the off button saves nothing and leaves the sheet open", async () => {
    const server = await open();
    await newEntry();
    await tap(inDialog().getByRole("button", { name: "Transport" }));
    const button = inDialog().getByRole("button", { name: "Enter an Amount" });
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    expect(server.api.addTransaction).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("a double-tapped Add Expense saves once", async () => {
    const server = await open("/transactions", { overrides: { addTransaction: never } });
    await newEntry();
    await tap(inDialog().getByRole("button", { name: "Transport" }));
    await enterAmount("5");
    const button = inDialog().getByRole("button", { name: "Add Expense" });
    fireEvent.click(button);
    fireEvent.click(button);
    await settle(100);
    if (button.isConnected) fireEvent.click(button);
    await settle();
    expect(server.api.addTransaction).toHaveBeenCalledTimes(1);
  });

  it("editing an entry shows its amount and an enabled Save button", async () => {
    await open();
    await tap(screen.getByRole("button", { name: "Edit Kopi" }));
    expect(amountField()).toHaveTextContent(/\$6\.00/);
    expect(amountField()).not.toHaveAccessibleName(/not set/);
    const save = inDialog().getByRole("button", { name: /^Save/ });
    expect(isOff(save)).toBe(false);
    expect(inDialog().queryByRole("button", { name: "Enter an Amount" })).not.toBeInTheDocument();
  });
});

describe("entry sheet: labels (R28, R32)", () => {
  it("the amount has a visible Amount label and keeps its accessible name", async () => {
    await open();
    await newEntry();
    expect(inDialog().getByText("Amount")).toBeVisible();
    expect(inDialog().getByRole("button", { name: "Amount, not set. Opens calculator." })).toBeInTheDocument();
  });

  it.each([
    ["Description · Optional", () => description()],
    ["Date", () => dateInput()],
    ["Account", () => inDialog().getByRole("button", { name: /^Paid from:/ })],
  ])("the label %j is tied to its field", async (text, field) => {
    await open("/transactions", { me: { accounts } });
    await newEntry();
    const label = labelReading(text);
    expect(label, `no label reading ${text}`).toBeTruthy();
    expect(label.control).toBe(field());
  });

  it.each([
    ["Description · Optional", () => description()],
    ["Date", () => dateInput()],
  ])("tapping the label %j focuses its field", async (text, field) => {
    await open();
    await newEntry();
    const user = userEvent.setup();
    await user.click(labelReading(text));
    expect(field()).toHaveFocus();
  });

  it("the date input keeps an accessible name and is reachable by keyboard", async () => {
    await open();
    await newEntry();
    const input = dateInput();
    expect(input).toHaveAttribute("type", "date");
    expect(input).toHaveAccessibleName(/^Date/);
    expect(input.tabIndex).toBeGreaterThanOrEqual(0);
    expect(input).not.toBeDisabled();
    expect(input.closest('[aria-hidden="true"]')).toBeNull();
  });
});

describe("entry sheet: focus stays put (R31, ADR 0018)", () => {
  it("picking a category leaves focus on the tile, not the description or the keypad", async () => {
    await open();
    await newEntry();
    const user = userEvent.setup();
    const tile = inDialog().getByRole("button", { name: "Transport" });
    await user.click(tile);
    await settle(200);
    expect(description()).not.toHaveFocus();
    expect(tile).toHaveFocus();
    expect(inDialog().queryByRole("button", { name: /^Use\b/ })).not.toBeInTheDocument();
  });

  it.each([
    ["with no amount yet", ""],
    ["with the amount and category filled in", "12"],
  ])("Return in Description puts the keyboard away, %s, and neither submits nor opens the keypad", async (_, amount) => {
    const server = await open();
    await newEntry();
    await tap(inDialog().getByRole("button", { name: "Transport" }));
    if (amount) await enterAmount(amount);
    const user = userEvent.setup();
    await user.type(description(), "Chicken rice{Enter}");
    await settle(300);
    expect(server.api.addTransaction).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(description()).toHaveValue("Chicken rice");
    expect(description()).not.toHaveFocus();
    expect(inDialog().queryByRole("button", { name: /^Use\b/ })).not.toBeInTheDocument();
  });
});

describe("entry sheet: the date (R33, R34)", () => {
  it("a new entry is dated today, in words", async () => {
    await open();
    await newEntry();
    expect(dateInput()).toHaveValue("2026-03-10");
    expect(inDialog().getByText("Today, 10 Mar")).toBeInTheDocument();
  });

  it.each([
    ["2026-03-09", "Yesterday, 9 Mar"],
    ["2026-03-02", "2 Mar"],
    ["2026-01-31", "31 Jan"],
    ["2025-11-12", "12 Nov 2025"],
    ["2026-03-10", "Today, 10 Mar"],
  ])("changing the date to %s reads %j", async (value, shown) => {
    await open();
    await newEntry();
    await pickDate(value);
    expect(inDialog().getByText(shown)).toBeInTheDocument();
    expect(dateInput()).toHaveValue(value);
  });

  it("the words follow each change of the date, not just the first", async () => {
    await open();
    await newEntry();
    await pickDate("2026-03-09");
    expect(inDialog().getByText("Yesterday, 9 Mar")).toBeInTheDocument();
    await pickDate("2025-12-25");
    expect(inDialog().getByText("25 Dec 2025")).toBeInTheDocument();
    expect(inDialog().queryByText("Yesterday, 9 Mar")).not.toBeInTheDocument();
    await pickDate("2026-03-10");
    expect(inDialog().getByText("Today, 10 Mar")).toBeInTheDocument();
    expect(inDialog().queryByText("25 Dec 2025")).not.toBeInTheDocument();
  });

  it("just after local midnight, Today is the device's day, not UTC's", async () => {
    // 00:30 on 10 Mar here is still 9 Mar in UTC for any zone ahead of it.
    setDeviceDate(TODAY);
    vi.setSystemTime(new Date(2026, 2, 10, 0, 30));
    renderAt("/transactions", makeServer({ today: TODAY, mode: "month", period: MONTH, ledger }));
    await settle(900);
    await newEntry();
    expect(dateInput()).toHaveValue("2026-03-10");
    expect(inDialog().getByText("Today, 10 Mar")).toBeInTheDocument();
  });

  it("across a year boundary, yesterday is still Yesterday", async () => {
    await open("/transactions", { ledger: [entry("n", "2027-01-01", "expense", 5, "New Year kopi")], period: { ...MONTH, start: "2027-01-01", end: "2027-01-31" } }, "2027-01-01");
    await newEntry();
    expect(inDialog().getByText("Today, 1 Jan")).toBeInTheDocument();
    await pickDate("2026-12-31");
    // GUESS: "Yesterday" names the day, so the year isn't added though it's last year's.
    expect(inDialog().getByText("Yesterday, 31 Dec")).toBeInTheDocument();
  });

  it("an open sheet moves Today to Yesterday when the device's day changes", async () => {
    await open();
    await newEntry();
    expect(inDialog().getByText("Today, 10 Mar")).toBeInTheDocument();
    // The phone is put down past midnight and the app comes back to the front.
    holder.today = "2026-03-11";
    vi.setSystemTime(new Date(2026, 2, 11, 0, 5));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    await settle(400);
    expect(inDialog().getByText("Yesterday, 10 Mar")).toBeInTheDocument();
    expect(dateInput()).toHaveValue("2026-03-10");
  });

  it("an open sheet crossing New Year's midnight reads Yesterday, 31 Dec", async () => {
    await open("/transactions", { ledger: [entry("n", "2026-12-20", "expense", 5, "Christmas kopi")], period: { ...MONTH, start: "2026-12-01", end: "2026-12-31" } }, "2026-12-31");
    await newEntry();
    expect(inDialog().getByText("Today, 31 Dec")).toBeInTheDocument();
    holder.today = "2027-01-01";
    vi.setSystemTime(new Date(2027, 0, 1, 0, 5));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    await settle(400);
    // GUESS: no year beside "Yesterday", as above.
    expect(inDialog().getByText("Yesterday, 31 Dec")).toBeInTheDocument();
  });

  it.fails("the date input can't be set past tomorrow (max is today, or tomorrow for timezone skew)", async () => {
    await open();
    await newEntry();
    expect(["2026-03-10", "2026-03-11"]).toContain(dateInput().getAttribute("max"));
  });
});

// ── the keypad (R35, R36) ───────────────────────────────────────────────

describe("keypad: one primary (R35)", () => {
  it("is titled Amount, with no Calculator and no Cancel", async () => {
    await open();
    await newEntry();
    await openKeypad();
    expect(inDialog().getByRole("heading", { name: "Amount" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /calculator/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /calculator/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^cancel$/i })).not.toBeInTheDocument();
    expect(keypadClose()).toBeInTheDocument();
  });

  it("= works the sum out and leaves the keypad open", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("8+4.50=");
    expect(inDialog().getByRole("heading", { name: "Amount" })).toBeInTheDocument();
    expect(keypadUseButton()).toHaveAccessibleName("Use $12.50");
    expect(isOff(keypadUseButton())).toBe(false);
    expect(screen.queryByRole("button", { name: /^(Enter an Amount|Add Expense)$/ })).not.toBeInTheDocument();
  });

  it("Use carries the live figure as it changes", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("8");
    expect(keypadUseButton()).toHaveAccessibleName("Use $8.00");
    await press("+4.50");
    expect(keypadUseButton()).toHaveAccessibleName("Use $12.50");
    await press("*2");
    expect(keypadUseButton()).toHaveAccessibleName(/^Use \$(17\.00|25\.00)$/);
  });

  it("shows the expression under the result", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("8+4.50");
    // The result may carry the entry's sign (−$12.50 for an expense); R35 doesn't say.
    const result = inDialog().getByText(/^[−+-]?\$12\.50$/);
    const expression = inDialog().getByText("8 + 4.50");
    expect(follows(result, expression)).toBe(true);
  });

  it("Use is off with nothing typed", async () => {
    await open();
    await newEntry();
    await openKeypad();
    expect(isOff(keypadUseButton())).toBe(true);
    fireEvent.click(keypadUseButton());
    await settle();
    expect(inDialog().getByRole("heading", { name: "Amount" })).toBeInTheDocument();
  });

  it("Use is off while the sum waits for its next figure ('8 +')", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("8+");
    expect(isOff(keypadUseButton())).toBe(true);
    expect(keypadUseButton()).not.toHaveAccessibleName(/\$8\.00/);
  });
});

describe("keypad: the figures (R36, ADR 0010)", () => {
  it("0.1 + 0.2 uses $0.30, and puts $0.30 on the entry", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("0.1+0.2");
    expect(keypadUseButton()).toHaveAccessibleName("Use $0.30");
    await tap(keypadUseButton());
    expect(amountField()).toHaveTextContent(/\$0\.30/);
    expect(amountField()).not.toHaveTextContent(/0\.3000|0\.29/);
  });

  it("a negative result can't be used, and never reads as a negative amount", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("5-8");
    // GUESS: an entry's sign comes from Expense / Income, so a negative figure is refused.
    expect(isOff(keypadUseButton())).toBe(true);
    expect(keypadUseButton()).not.toHaveAccessibleName(/[-−]\$?3/);
    expect(dialog()).not.toHaveTextContent(/NaN/);
  });

  it("dividing by zero can't be used and shows no Infinity or NaN", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("5/0");
    // GUESS: there is no figure to use, so Use stays off.
    expect(isOff(keypadUseButton())).toBe(true);
    await press("=");
    expect(dialog()).not.toHaveTextContent(/Infinity|NaN|∞/);
    expect(isOff(keypadUseButton())).toBe(true);
  });

  it("a huge figure shows its separators while it's typed, on Use and on the entry", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("1234");
    expect(dialog()).toHaveTextContent("1,234");
    await press("567");
    expect(dialog()).toHaveTextContent("1,234,567");
    expect(keypadUseButton()).toHaveAccessibleName("Use $1,234,567.00");
    await tap(keypadUseButton());
    expect(amountField()).toHaveTextContent("$1,234,567.00");
  });

  it("the largest amount, $1,000,000,000.00, can be used; a cent more can't", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("1000000000");
    expect(keypadUseButton()).toHaveAccessibleName("Use $1,000,000,000.00");
    expect(isOff(keypadUseButton())).toBe(false);
    await press(".01");
    expect(isOff(keypadUseButton())).toBe(true);
  });

  it("✕ closes without changing the amount", async () => {
    await open();
    await newEntry();
    await enterAmount("12");
    expect(amountField()).toHaveTextContent(/\$12\.00/);
    await openKeypad();
    await press("C9");
    await tap(keypadClose());
    expect(screen.queryByRole("heading", { name: "Amount" })).not.toBeInTheDocument();
    expect(amountField()).toHaveTextContent(/\$12\.00/);
    expect(isOff(inDialog().getByRole("button", { name: "Add Expense" }))).toBe(false);
  });

  it("✕ with nothing used leaves the amount not set", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("9");
    await tap(keypadClose());
    expect(inDialog().getByRole("button", { name: "Amount, not set. Opens calculator." })).toBeInTheDocument();
    expect(isOff(inDialog().getByRole("button", { name: "Enter an Amount" }))).toBe(true);
  });

  it("Use fills the amount and the submit button becomes Add Expense", async () => {
    await open();
    await newEntry();
    await openKeypad();
    await press("12.5");
    await tap(keypadUseButton());
    expect(screen.queryByRole("heading", { name: "Amount" })).not.toBeInTheDocument();
    expect(amountField()).toHaveTextContent(/\$12\.50/);
    expect(amountField()).not.toHaveAccessibleName(/not set/);
    expect(isOff(inDialog().getByRole("button", { name: "Add Expense" }))).toBe(false);
  });

  it("a saved entry carries the amount Use put on it", async () => {
    const server = await open("/transactions", { overrides: { addTransaction: async (payload) => ({ ...payload, _id: "n1", date: `${payload.date}T00:00:00.000Z` }) } });
    await newEntry();
    await tap(inDialog().getByRole("button", { name: "Transport" }));
    await openKeypad();
    await press("0.1+0.2");
    await tap(keypadUseButton());
    await tap(submit());
    expect(server.api.addTransaction).toHaveBeenCalledTimes(1);
    expect(server.api.addTransaction.mock.calls[0][0]).toMatchObject({ amount: 0.3, type: "expense", category: "Transport" });
  });
});
