// What the entry sheet shows about itself: the submit button's two states, and
// (further down) its labels and the date. Saving and the ledger are covered by
// the page's suite, except the date rule (ticket 27): what a save sends for the
// day, and that a day past today is refused before anything is sent.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitForElementToBeRemoved, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AddTransactionSheet from "@/components/AddTransactionSheet";
import { addTransaction } from "@/api/endpoints";
import { emptyForm } from "@/lib/entryDraft";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
// No network: a save resolves as the server would, with the row it stored.
vi.mock("@/api/endpoints", async (original) => ({
  ...(await original()),
  addTransaction: vi.fn(async (payload) => ({ _id: "saved-1", ...payload })),
  updateTransaction: vi.fn(async (id, patch) => ({ _id: id, ...patch })),
}));
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [], addRule: vi.fn() }) }));
let mockAccounts = [];
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    accounts: mockAccounts,
    active: mockAccounts,
    hasAccounts: mockAccounts.length > 0,
    getAccount: (id) => mockAccounts.find((a) => a.id === id),
    defaultAccountId: () => mockAccounts[0]?.id ?? "",
    rememberAccount: vi.fn(),
  }),
}));
vi.mock("@/hooks/useCategories", async () => {
  const { Tag } = await import("lucide-react");
  const cat = (name, type) => ({ name, type, color: "#888", icon: Tag });
  return {
    useCategories: () => ({
      categoriesByType: { expense: [cat("F & B", "expense")], income: [cat("Job", "income")] },
      getCategory: (name) => cat(name),
      addCategory: vi.fn(),
    }),
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  mockAccounts = [];
});

const open = (props = { type: "expense" }) =>
  render(<AddTransactionSheet onClose={vi.fn()} {...props} />);

/** Open the keypad, type, and put the figure on the entry. Plain events, so it
 *  also works under the fake clock the date tests run on. */
const enterAmount = (keys) => {
  fireEvent.click(screen.getByRole("button", { name: /^Amount,/ }));
  const keypad = screen.getByRole("button", { name: "Clear" });
  for (const key of keys) fireEvent.keyDown(keypad, { key });
  fireEvent.click(screen.getByRole("button", { name: /^Use/ }));
};

describe("the keypad sheet", () => {
  it("is titled Amount, and its close button leaves the amount as it was", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AddTransactionSheet type="expense" onClose={onClose} />);
    enterAmount("12");

    await user.click(screen.getByRole("button", { name: /^Amount,/ }));
    expect(screen.getByRole("heading", { name: "Amount" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.click(screen.getByRole("button", { name: "9" }));
    await user.click(screen.getByRole("button", { name: "Back to form" }));

    expect(
      screen.getByRole("button", { name: "Amount, 12.00 dollars. Opens calculator." })
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

const existing = {
  id: "t1",
  type: "expense",
  description: "Kopi",
  amount: 1.8,
  category: "F & B",
  date: "2026-08-05T00:00:00.000Z",
};

const expectOff = () =>
  expect(screen.getByRole("button", { name: "Enter an Amount" })).toHaveAttribute(
    "aria-disabled",
    "true"
  );

const expectOn = (name) => {
  const button = screen.getByRole("button", { name });
  expect(button).toBeEnabled();
  expect(button).not.toHaveAttribute("aria-disabled");
};

// ADR 0037: a switch of type keeps Repeat Monthly and drops a failed save's message.
describe("switching type with Repeat Monthly", () => {
  const repeatSwitch = () => screen.getByRole("switch", { name: /Repeat Monthly/ });

  it("keeps Repeat Monthly through a switch to Income and back", async () => {
    const user = userEvent.setup();
    open();
    await user.click(repeatSwitch());
    expect(repeatSwitch()).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Income" }));
    expect(repeatSwitch()).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Expense" }));
    expect(repeatSwitch()).toBeChecked();
  });

  it.each([
    ["expense", "Income"],
    ["income", "Expense"],
  ])("after a failed %s save, keeps Repeat Monthly and clears the old message on a switch", async (from, to) => {
    const user = userEvent.setup();
    const restore = {
      form: { ...emptyForm(""), amount: "12", category: "F & B" },
      message: "Couldn't save. Try again.",
      repeat: true,
    };
    open({ type: from, restore });
    expect(screen.getByText("Couldn't save. Try again.")).toBeInTheDocument();
    expect(repeatSwitch()).toBeChecked();

    await user.click(screen.getByRole("button", { name: to }));

    expect(screen.queryByText("Couldn't save. Try again.")).not.toBeInTheDocument();
    expect(repeatSwitch()).toBeChecked();
  });
});

describe("the submit button says what's missing", () => {
  it("is off and asks for an amount while there is none", () => {
    open();

    expectOff();
    expect(screen.queryByRole("button", { name: "Add Expense" })).not.toBeInTheDocument();
  });

  it.each([
    ["expense", "Add Expense"],
    ["income", "Add Income"],
  ])("reads for an %s once there is an amount", (type, label) => {
    open({ type });

    enterAmount("12");

    expectOn(label);
  });

  it("keeps the amount through a switch to Income and back", async () => {
    const user = userEvent.setup();
    open();
    enterAmount("12");
    const kept = () =>
      screen.getByRole("button", { name: "Amount, 12.00 dollars. Opens calculator." });

    await user.click(screen.getByRole("button", { name: "Income" }));
    expect(kept()).toBeInTheDocument();
    expectOn("Add Income");

    await user.click(screen.getByRole("button", { name: "Expense" }));
    expect(kept()).toBeInTheDocument();
    expectOn("Add Expense");
  });

  // ADR 0032: the category still resets, and Paid back is an expense's alone.
  it("keeps the description, date and account through a switch, but not the category", async () => {
    vi.mocked(addTransaction).mockClear();
    mockAccounts = [
      { id: "a1", name: "DBS", color: "#888" },
      { id: "a2", name: "Cash", color: "#888" },
    ];
    const user = userEvent.setup();
    open();
    enterAmount("12");
    await user.click(screen.getByRole("button", { name: "F & B" }));
    await user.type(screen.getByLabelText("Description"), "Chicken rice");
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-08-05" } });
    await user.click(screen.getByLabelText("Account"));
    await user.click(screen.getByRole("button", { name: "Cash" }));
    fireEvent.click(screen.getByRole("button", { name: /^Paid back by friends,/ }));
    for (const key of "5") fireEvent.keyDown(screen.getByRole("button", { name: "Clear" }), { key });
    fireEvent.click(screen.getByRole("button", { name: /^Use/ }));
    const kept = () => {
      expect(screen.getByLabelText("Description")).toHaveValue("Chicken rice");
      expect(screen.getByLabelText("Date")).toHaveValue("2026-08-05");
      expect(screen.getByLabelText("Account")).toHaveTextContent("Cash");
    };

    await user.click(screen.getByRole("button", { name: "Income" }));
    kept();

    await user.click(screen.getByRole("button", { name: "Add Income" }));
    expect(screen.getByText("Choose a category.")).toBeInTheDocument();
    expect(addTransaction).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Expense" }));
    kept();
    expect(screen.getByRole("button", { name: "F & B" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/\$5\.00/)).not.toBeInTheDocument();
  });

  it("keeps the amount when the keypad is cleared and closed without using it", async () => {
    const user = userEvent.setup();
    open();
    enterAmount("12");

    await user.click(screen.getByRole("button", { name: /^Amount,/ }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.click(screen.getByRole("button", { name: "Back to form" }));

    expectOn("Add Expense");
  });

  it("is off again once the draft's amount is cleared by reopening the sheet", async () => {
    const { rerender } = open();
    enterAmount("12");

    rerender(<AddTransactionSheet type={null} onClose={vi.fn()} />);
    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));
    rerender(<AddTransactionSheet type="expense" onClose={vi.fn()} />);

    expectOff();
  });

  it("shows an edited entry's amount and is on", () => {
    open({ editing: existing });

    expect(
      screen.getByRole("button", { name: "Amount, 1.80 dollars. Opens calculator." })
    ).toBeInTheDocument();
    expectOn("Save Changes");
  });
});

// The device's clock, in local time. Month is 1-based.
const at = (y, m, d, h = 12, min = 0) => {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout"],
    now: new Date(y, m - 1, d, h, min),
  });
};

const dateInput = () => screen.getByLabelText("Date");
const pickDate = (value) => fireEvent.change(dateInput(), { target: { value } });

describe("the date reads like a person would say it", () => {
  it.each([
    ["2026-11-16", "Today, 16 Nov"],
    ["2026-11-15", "Yesterday, 15 Nov"],
    ["2026-11-12", "12 Nov"],
    ["2026-11-17", "17 Nov"],
    ["2025-11-12", "12 Nov 2025"],
    ["2026-09-03", "3 Sep"],
  ])("shows %s as %s, following the field as it changes", (value, shown) => {
    at(2026, 11, 16);
    open();

    pickDate(value);

    expect(screen.getByText(shown)).toBeInTheDocument();
    expect(dateInput()).toHaveValue(value);
  });

  it("asks for a date when the field is emptied", () => {
    at(2026, 11, 16);
    open();

    pickDate("");

    expect(screen.getByText("Choose a date")).toBeInTheDocument();
  });

  // The entry keeps the day it was drafted for, so the words have to move, and
  // the picker's latest day moves with the device's today (ticket 27).
  it.each([
    [[2026, 11, 16], "Today, 16 Nov", "Yesterday, 16 Nov", "2026-11-16", "2026-11-17"],
    [[2026, 12, 31], "Today, 31 Dec", "Yesterday, 31 Dec", "2026-12-31", "2027-01-01"],
  ])("follows the device's day past midnight while the sheet is open (%j)", (day, before, after, saved, nextDay) => {
    at(...day, 23, 59);
    open();
    expect(screen.getByText(before)).toBeInTheDocument();
    expect(dateInput()).toHaveAttribute("max", saved);

    act(() => vi.advanceTimersByTime(2 * 60 * 1000));

    expect(screen.getByText(after)).toBeInTheDocument();
    expect(dateInput()).toHaveValue(saved);
    expect(dateInput()).toHaveAttribute("max", nextDay);
  });

  it("catches up when the app comes back to the front, timers having slept", () => {
    at(2026, 11, 16);
    open();

    vi.setSystemTime(new Date(2026, 10, 18, 9, 0));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(screen.getByText("16 Nov")).toBeInTheDocument();
  });
});

// Ticket 27: nothing dated after the device's today, whether picked or typed.
describe("the date can't be later than today", () => {
  const fillExpense = () => {
    fireEvent.click(screen.getByRole("button", { name: "F & B" }));
    enterAmount("5");
    fireEvent.click(screen.getByRole("button", { name: "Add Expense" }));
  };

  it("saves the day it was drafted for after midnight passes", () => {
    at(2026, 3, 10, 23, 59);
    open({ type: "expense", onAdded: vi.fn(), onSaved: vi.fn(), onFailed: vi.fn() });

    act(() => vi.advanceTimersByTime(2 * 60 * 1000));
    fillExpense();

    expect(addTransaction).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-03-10", amount: 5 }));
  });

  it("refuses a date typed past today before the sheet closes", () => {
    at(2026, 3, 10);
    const onAdded = vi.fn();
    open({ type: "expense", onAdded, onSaved: vi.fn(), onFailed: vi.fn() });

    pickDate("2026-03-12");
    fillExpense();

    expect(screen.getByText("Choose today or an earlier date.")).toBeInTheDocument();
    expect(onAdded).not.toHaveBeenCalled();
    expect(addTransaction).not.toHaveBeenCalled();
  });

  it("keeps an entry dated after today editable, as one logged further east is", () => {
    at(2026, 3, 10);
    const onUpdated = vi.fn();
    open({
      editing: { ...existing, date: "2026-03-11T00:00:00.000Z" },
      onUpdated,
      onSaved: vi.fn(),
      onFailed: vi.fn(),
    });
    expect(dateInput()).toHaveAttribute("max", "2026-03-11");

    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Teh" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(screen.queryByText("Choose today or an earlier date.")).not.toBeInTheDocument();
    expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ description: "Teh" }));
  });
});

describe("the fields carry visible labels", () => {
  it.each([
    ["Description", "Description"],
    ["Date", "Date"],
  ])("ties the %s label to its field", (text, name) => {
    open();

    const label = screen.getByText(text, { selector: "label" });
    expect(label.control).toBe(screen.getByLabelText(name, { selector: "input" }));
  });

  it("says the description is optional", () => {
    open();

    expect(screen.getByText("Description", { selector: "label" })).toHaveTextContent(
      "Description · Optional"
    );
  });

  it("ties the Account label to the account field", () => {
    mockAccounts = [{ id: "a1", name: "DBS", color: "#888" }];
    open();

    expect(screen.getByText("Account", { selector: "label" }).control).toBe(
      screen.getByRole("button", { name: "Paid from: DBS. Choose account" })
    );
  });

  it("keeps the date a real input, reachable by keyboard", () => {
    open();

    expect(dateInput()).toHaveAttribute("type", "date");
    expect(dateInput()).not.toHaveAttribute("tabindex", "-1");
    expect(dateInput()).not.toHaveAttribute("aria-hidden");
  });
});
