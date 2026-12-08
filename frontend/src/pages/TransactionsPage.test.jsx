// The add-entry sheet's fast path. Typing is the slowest step in this form, so
// the description is optional and the amount, category, date and account are
// each one press — all easy to break without noticing, because the form still
// *works* afterwards, it just costs more taps or saves a blank-looking row.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// Every fixture on this page is dated inside August 2026, and the add sheet
// dates a new entry "today" — so today has to be in that window too. Left to
// the real clock this suite passed until September 2026 and then started
// dropping newly added rows outside the period it was showing.
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-08-12",
}));

const addTransaction = vi.fn();
const updateTransaction = vi.fn();
const addCategory = vi.fn();

const NO_TOTALS = { period: null, accounts: [], totals: {} };
let mockTotals = NO_TOTALS;
let mockTransactions = [];
let mockTransfers = [];
const removeTransfer = vi.fn();
const addTransfer = vi.fn();
const removeTransaction = vi.fn();
// Asked after an add, for what the entry did to today. Offline by default, so
// every confirmation below that doesn't care is the plain one.
const fetchStreak = vi.fn();
// Counts Account Activity's fetches, so a test can tell it was asked again.
const fetchTotals = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchStreak: (...args) => fetchStreak(...args),
  fetchTransactions: () => Promise.resolve(mockTransactions),
  addTransaction: (...args) => addTransaction(...args),
  updateTransaction: (...args) => updateTransaction(...args),
  removeTransaction: (...args) => removeTransaction(...args),
  fetchTransfers: () => Promise.resolve(mockTransfers),
  removeTransfer: (...args) => removeTransfer(...args),
  addTransfer: (...args) => addTransfer(...args),
  // Account activity sits above the list on this page. It has its own suite;
  // here it just needs to resolve, and with no accounts created it renders
  // nothing anyway.
  fetchAccountTotals: (...args) => {
    fetchTotals(...args);
    return Promise.resolve(mockTotals);
  },
}));
// Reassigned where whether the account is new is the subject.
let mockUser = { savingsByMonth: {} };
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mockUser }),
}));
const showToast = vi.fn();
const successToast = vi.fn();
const errorToast = vi.fn();
const infoToast = vi.fn();
const dismissToast = vi.fn();
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({
    success: (...args) => successToast(...args),
    error: (...args) => errorToast(...args),
    info: (...args) => infoToast(...args),
    show: (...args) => showToast(...args),
    dismiss: (...args) => dismissToast(...args),
  }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
// Accounts are opt-in: with none created, every piece of account UI hides and
// the form behaves exactly as it did before the feature. Overridden per-test
// below where the picker itself is under test.
let mockAccounts = [];
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    accounts: mockAccounts,
    active: mockAccounts.filter((a) => !a.archived),
    hasAccounts: mockAccounts.filter((a) => !a.archived).length > 0,
    getAccount: (id) => mockAccounts.find((a) => a.id === id),
    addAccount: vi.fn(),
    updateAccount: vi.fn(),
    removeAccount: vi.fn(),
    defaultAccountId: () => mockAccounts.filter((a) => !a.archived)[0]?.id ?? "",
    rememberAccount: vi.fn(),
  }),
}));

const addRule = vi.fn();
let mockRules = [];
vi.mock("@/hooks/useRecurring", () => ({
  useRecurring: () => ({
    rules: mockRules,
    addRule: (...args) => addRule(...args),
    updateRule: vi.fn(),
    removeRule: vi.fn(),
  }),
}));

// A running period, so the ledger has a window and transfers get fetched.
// The object is hoisted, not rebuilt per call: `current` feeds a useCallback
// dependency, and a fresh identity each render would spin the load effect
// forever. The real provider keeps it in state, so it is stable there too.
const mockPeriod = {
  loading: false,
  mode: "month",
  noun: "month",
  current: { start: "2026-08-01", end: "2026-08-31", savings: 0 },
};
vi.mock("@/hooks/useBudgetPeriod", () => ({
  useBudgetPeriod: () => mockPeriod,
}));

// The entry sheet no longer branches on pointer type — the amount is the same
// keypad hero everywhere. The transfer sheet still reads this, so the mock
// stays; nothing here flips it.
vi.mock("@/hooks/useCoarsePointer", () => ({ useCoarsePointer: () => true }));

// The picker changes shape with the number of categories, and the delete list
// only exists once you have your own, so both are per-test knobs.
let mockExpenseCategories = ["F & B", "Transport"];
let mockCustom = [];
vi.mock("@/hooks/useCategories", async () => {
  const { Tag } = await import("lucide-react");
  const cat = (name) => ({ name, type: "expense", color: "#888", icon: Tag });
  return {
    useCategories: () => ({
      categoriesByType: {
        expense: mockExpenseCategories.map(cat),
        income: [cat("Allowance")],
      },
      getCategory: (name) => cat(name),
      addCategory: (...args) => addCategory(...args),
      removeCategory: vi.fn(),
      custom: mockCustom,
    }),
  };
});

import { MemoryRouter, useLocation } from "react-router-dom";
import { AddEntryProvider } from "@/hooks/useAddEntry";

import TransactionsPage from "@/pages/TransactionsPage";
import ToastViewport from "@/components/ToastViewport";
import { deletedMessage } from "@/hooks/useLedgerDeletes";

// The page reads router state so the app-shell add button can ask it to open
// the sheet. Rendering it bare would throw, so give it the Router it has in
// the real app. `initialEntries` lets a test arrive "via the + button".
const renderPage = (state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/transactions", state }]}>
      <AddEntryProvider><TransactionsPage /></AddEntryProvider>
    </MemoryRouter>
  );

/** Reports the router state back to the test, so it can be asserted on. */
function LocationProbe({ onState }) {
  onState(useLocation().state);
  return null;
}

/** Open the expense sheet and hand back its scope. */
const openExpenseSheet = async () => {
  renderPage({ openAdd: "expense" });
  return within(await screen.findByRole("dialog"));
};

// The undo window's timer, held rather than waited out: the 10s commit is
// run by hand, and nothing else is slowed down.
const holdUndoWindow = () => {
  const held = [];
  const realSetTimeout = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation((fn, ms, ...rest) =>
    ms === 10000 ? (held.push(fn), 0) : realSetTimeout(fn, ms, ...rest)
  );
  return () => act(() => held.splice(0).forEach((fn) => fn()));
};

const submitted = () => addTransaction.mock.calls.at(-1)[0];

/**
 * Type an amount into the sheet.
 *
 * The amount is one control on every device now — the 44px hero opens the
 * keypad, and the keypad takes digits, operators and Enter from a hardware
 * keyboard, so there is no plain input left to type into on desktop.
 */
const enterAmount = async (user, sheet, keys) => {
  await user.click(sheet.getByLabelText(/^Amount/));
  for (const key of String(keys)) {
    await user.click(
      screen.getByRole("button", { name: key === "." ? "Decimal point" : key })
    );
  }
  await user.click(screen.getByRole("button", { name: /^Use/ }));
};

/** The account field in the entry sheet, which reads as its current value. */
const accountField = (sheet) =>
  sheet.getByRole("button", { name: /^Paid (from|into):/ });

/**
 * Open the entry sheet's account chips and tag the entry to one. Scoped to the
 * chip group: the field above it names the same account, so an unscoped query
 * matches both.
 */
const tagAccount = async (user, sheet, name) => {
  await user.click(accountField(sheet));
  const chips = within(sheet.getByRole("group", { name: /^Paid (from|into)$/ }));
  await user.click(chips.getByRole("button", { name }));
};

/** The account filter trigger, whose label changes with the selection. */
const accountButton = () =>
  screen.getByRole("button", { name: /^Filter(ing)? by/ });

/** Open the account filter sheet and choose one. */
const pickAccount = async (user, name) => {
  await user.click(accountButton());
  const sheet = within(screen.getByRole("dialog"));
  await user.click(sheet.getByRole("button", { name }));
};

beforeEach(() => {
  mockExpenseCategories = ["F & B", "Transport"];
  mockCustom = [];
  mockAccounts = [];
  mockTotals = NO_TOTALS;
  mockTransactions = [];
  mockTransfers = [];
  removeTransfer.mockReset().mockResolvedValue({});
  addTransfer.mockReset().mockResolvedValue({});
  removeTransaction.mockReset().mockResolvedValue({});
  addTransaction.mockReset().mockImplementation((payload) =>
    Promise.resolve({ ...payload, _id: "t1", date: `${payload.date}T00:00:00.000Z` })
  );
  // The API answers a PATCH with the whole row, not just the patch, so the
  // page can swap it straight into the ledger.
  updateTransaction.mockReset().mockImplementation((id, patch) =>
    Promise.resolve({ ...mockTransactions.find((t) => t._id === id), ...patch })
  );
  addCategory.mockReset();
  addRule.mockReset().mockResolvedValue({});
  mockRules = [];
  showToast.mockReset();
  successToast.mockReset();
  errorToast.mockReset();
  infoToast.mockReset();
  dismissToast.mockReset();
  fetchTotals.mockReset();
  fetchStreak.mockReset().mockRejectedValue(new Error("offline"));
});

describe("optional description", () => {
  it("saves the category name when the description is left blank", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.click(sheet.getByLabelText(/^Amount/));
    await user.click(screen.getByRole("button", { name: "4" }));
    await user.click(screen.getByRole("button", { name: /^Use/ }));
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    expect(submitted()).toMatchObject({
      description: "F & B",
      category: "F & B",
      amount: 4,
    });
  });

  it("shows the fallback in the placeholder, so it isn't a surprise", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    expect(sheet.getByLabelText("Description")).toHaveAttribute(
      "placeholder",
      "e.g. Lunch"
    );
    await user.click(sheet.getByRole("button", { name: /Transport/ }));
    expect(sheet.getByLabelText("Description")).toHaveAttribute(
      "placeholder",
      "Transport"
    );
  });

  it("prefers what you typed over the fallback", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.type(sheet.getByLabelText("Description"), "Chicken rice");
    await user.click(sheet.getByLabelText(/^Amount/));
    await user.click(screen.getByRole("button", { name: "4" }));
    await user.click(screen.getByRole("button", { name: /^Use/ }));
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    expect(submitted().description).toBe("Chicken rice");
  });

  // The row you just saved is the one you most want to read back, and it used
  // to land mid-entrance — mounted at opacity 0 and left there, so the ledger
  // grew a row-shaped blank that only a reload filled in. Nothing about a new
  // row is animated now, so there is no frame in which it can be invisible.
  it("shows a new row's details the moment it lands", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.type(sheet.getByLabelText("Description"), "Chicken rice");
    await user.click(sheet.getByLabelText(/^Amount/));
    await user.click(screen.getByRole("button", { name: "4" }));
    await user.click(screen.getByRole("button", { name: /^Use/ }));
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    const row = await screen.findByRole("listitem");
    expect(within(row).getByText("Chicken rice")).toBeInTheDocument();
    expect(within(row).getByText("−$4.00")).toBeInTheDocument();
    // The entrance animation this guards against showed up here as an inline
    // `opacity: 0` that nothing ever cleared.
    expect(row.style.opacity).toBe("");
  });

  it("marks where the new row landed", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await enterAmount(user, sheet, "4");
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    const row = await screen.findByRole("listitem");
    // A tint laid over the row, never the row's own opacity — see above.
    expect(row.querySelector(".animate-row-land")).not.toBeNull();
    expect(row.style.opacity).toBe("");
  });

  it("still refuses a submit with no category", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(screen.getByRole("button", { name: "Enter an Amount" }));
    expect(sheet.getByText("Choose a category.")).toBeInTheDocument();
    expect(addTransaction).not.toHaveBeenCalled();
  });
});

// The sheet used to drive focus down the form for you — category tap jumped to
// the description, the description's return key opened the keypad. Each jump
// saved a tap and cost a keyboard flying up over the sheet mid-scroll, which is
// what made adding an entry feel like a fight. Every field below is one press;
// the user makes those presses. What's left to protect is that nothing moves on
// its own, and that Enter still can't submit a half-filled form.
describe("moving between fields", () => {
  it("leaves focus alone when a category is picked", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    const food = sheet.getByRole("button", { name: /F & B/ });
    await user.click(food);

    expect(sheet.getByLabelText("Description")).not.toHaveFocus();
    expect(food).toHaveFocus();
  });

  it("keeps what you typed when a category is corrected later on", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.type(sheet.getByLabelText("Description"), "Chicken rice");
    const transport = sheet.getByRole("button", { name: /Transport/ });
    await user.click(transport);

    // Picking the wrong tile first is common. Fixing it keeps what you typed,
    // and focus stays on the tile you just tapped.
    expect(sheet.getByLabelText("Description")).toHaveValue("Chicken rice");
    expect(transport).toHaveFocus();
  });

  it("puts the keyboard away on the description's return key, and submits nothing", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.type(sheet.getByLabelText("Description"), "Chicken rice{Enter}");

    // Return must not fall through to the form's implicit submit: the amount
    // isn't filled in yet, so that would only ever bounce back with errors.
    expect(addTransaction).not.toHaveBeenCalled();
    expect(sheet.getByLabelText("Description")).not.toHaveFocus();
    // And it doesn't open the keypad for you either — that's the one button
    // sitting right there under Amount.
    expect(screen.queryByRole("button", { name: /^Use/ })).not.toBeInTheDocument();
  });

  it("does the same with a real keyboard, without jumping to the amount", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.type(sheet.getByLabelText("Description"), "Chicken rice{Enter}");

    expect(sheet.getByLabelText(/^Amount/)).not.toHaveFocus();
    expect(addTransaction).not.toHaveBeenCalled();
  });
});

// With nothing logged, the search box and the type filter are hidden — there
// is nothing to narrow — so the old copy's "add income or an expense above"
// pointed at controls that weren't on screen. The empty state carries the
// action itself now.
describe("an empty ledger", () => {
  it("offers the entry sheet from the empty state, without leaving the page", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Nothing Logged Yet");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Add Your First Entry/ }));

    expect(await screen.findByRole("dialog", { name: "New Entry" })).toBeInTheDocument();
  });
});

describe("the page subtitle", () => {
  it("says the window is empty rather than leaving the tail off", async () => {
    renderPage();
    expect(await screen.findByText(/no entries yet/)).toBeInTheDocument();
    // The window itself stays: "nothing logged" means nothing logged in this
    // period, and in days mode that could be a fortnight.
    expect(screen.getByText(/August 2026/)).toBeInTheDocument();
  });

  it("counts them once there are any", async () => {
    mockTransactions = [
      {
        _id: "t1",
        date: "2026-08-05T00:00:00.000Z",
        type: "expense",
        amount: 12,
        category: "F & B",
        description: "Lunch",
      },
    ];
    renderPage();
    expect(await screen.findByText(/1 entry$/)).toBeInTheDocument();
  });
});

describe("adding a category", () => {
  // Six across, so twelve is two full rows. A third row is 81px the sheet
  // does not have on a short phone — with eight custom categories the old
  // grid pushed it to 1113px inside an 844px viewport, and the top ran off
  // the screen where nothing could scroll it back.
  describe("when there are more categories than the grid can hold", () => {
    const many = (n) => Array.from({ length: n }, (_, i) => `Category ${i + 1}`);

    it("keeps the grid at twelve", async () => {
      mockExpenseCategories = many(12);
      const sheet = await openExpenseSheet();

      expect(sheet.getByRole("button", { name: "Category 12" })).toBeInTheDocument();
      expect(
        sheet.queryByRole("button", { name: /Choose a category/ })
      ).not.toBeInTheDocument();
    });

    it("collapses to a field and a list at thirteen", async () => {
      mockExpenseCategories = many(13);
      const user = userEvent.setup();
      const sheet = await openExpenseSheet();

      // Nothing is on screen until you ask for it — that is the whole point.
      expect(sheet.queryByRole("button", { name: "Category 13" })).not.toBeInTheDocument();
      const field = sheet.getByRole("button", { name: /Choose a category/ });

      await user.click(field);
      await user.click(sheet.getByRole("button", { name: "Category 13" }));

      // The field reads back what was picked, and the list closes behind it.
      expect(sheet.getByRole("button", { name: /Category 13/ })).toBeInTheDocument();
      expect(sheet.queryByRole("button", { name: "Category 12" })).not.toBeInTheDocument();
    });

    it("still saves the category the list chose", async () => {
      mockExpenseCategories = many(13);
      const user = userEvent.setup();
      const sheet = await openExpenseSheet();

      await user.click(sheet.getByRole("button", { name: /Choose a category/ }));
      await user.click(sheet.getByRole("button", { name: "Category 7" }));
      await enterAmount(user, sheet, "4");
      await user.click(screen.getByRole("button", { name: "Add Expense" }));

      expect(submitted()).toMatchObject({ category: "Category 7" });
    });
  });

  it("offers New on the Category label line", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    // Not a tile in the grid: past twelve categories the grid becomes a list,
    // and a create affordance shaped like a category tile has nowhere to go.
    // On the label line it reads the same in both modes.
    const newButton = sheet.getByRole("button", { name: "New" });
    expect(newButton).toHaveAttribute("aria-expanded", "false");

    await user.click(newButton);
    expect(newButton).toHaveAttribute("aria-expanded", "true");
    expect(sheet.getByPlaceholderText("Category name")).toBeInTheDocument();
  });

  // Managing categories is a different job from using them, and it is not this
  // sheet's job at all. Deleting lives on More → Categories, beside Bank
  // accounts and Repeating entries. It briefly lived in this panel, which meant
  // pressing a button labelled "New" in order to remove something.
  it("creates categories but never deletes them", async () => {
    mockCustom = [{ id: "c1", name: "Gym", type: "expense", color: "#888" }];
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: "New" }));

    expect(sheet.getByPlaceholderText("Category name")).toBeInTheDocument();
    expect(sheet.queryByText("Your categories")).not.toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Remove Gym" })).not.toBeInTheDocument();
  });

  it("selects a newly created category, the same as tapping an existing tile", async () => {
    addCategory.mockResolvedValue({ name: "Groceries", type: "expense", color: "#888" });
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: "New" }));
    await user.type(sheet.getByPlaceholderText("Category name"), "Groceries");
    await user.click(sheet.getByRole("button", { name: "Create" }));

    // Selected, not merely created — you've just chosen a category either way.
    // The placeholder is what proves it: it becomes the name that will be
    // saved if the description is left blank.
    expect(sheet.getByLabelText("Description")).toHaveAttribute(
      "placeholder",
      "Groceries"
    );
  });
});

describe("tagging entries with an account", () => {
  const twoAccounts = [
    { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
    { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
  ];

  const fillAmount = async (user) => {
    await user.click(screen.getByRole("button", { name: "4" }));
    await user.click(screen.getByRole("button", { name: /^Use/ }));
  };

  it("shows no account UI at all before you make one", async () => {
    const sheet = await openExpenseSheet();

    expect(sheet.queryByRole("button", { name: /^Paid from:/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Filter by Account")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Move money between accounts/ })
    ).not.toBeInTheDocument();
  });

  it("sends the chosen account with the transaction", async () => {
    mockAccounts = twoAccounts;
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await tagAccount(user, sheet, /DBS/);
    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.click(sheet.getByLabelText(/^Amount/));
    await fillAmount(user);
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    expect(submitted().accountId).toBe("a2");
  });

  // The field reads as its value, so the preselection is visible without
  // opening anything — which is the whole point of remembering it.
  it("preselects the first account so it costs no extra tap", async () => {
    mockAccounts = twoAccounts;
    await openExpenseSheet();

    expect(accountField(screen)).toHaveAccessibleName(/Paid from: Trust/);
  });

  it("asks where income landed rather than where it came from", async () => {
    mockAccounts = twoAccounts;
    const user = userEvent.setup();
    // Arrive as the + button does — on Expense — then flip the sheet's own
    // toggle, which is the only route to income now the page buttons are gone.
    renderPage({ openAdd: "expense" });
    const sheet = within(await screen.findByRole("dialog"));
    expect(accountField(sheet)).toHaveAccessibleName(/^Paid from:/);

    await user.click(sheet.getByRole("button", { name: "Income" }));

    expect(accountField(sheet)).toHaveAccessibleName(/^Paid into:/);
  });

  // "offers the transfer action only with two accounts" moved to
  // AccountsCard.test.jsx — the button now lives in the Account activity card,
  // beside the accounts it moves between, and that card is stubbed out here.

  // Router state lives in history.state, which survives a reload. Left in
  // place, the request the + button wrote there is re-read on every refresh of
  // /transactions and the sheet opens again over the ledger, hours after the
  // tap that asked for it.
  it("consumes the open-add request, so a refresh doesn't reopen the sheet", async () => {
    let state;
    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/transactions", state: { openAdd: "expense" } }]}
      >
        <AddEntryProvider><TransactionsPage /></AddEntryProvider>
        <LocationProbe onState={(s) => (state = s)} />
      </MemoryRouter>
    );

    await screen.findByRole("dialog");
    expect(state).toBeNull();
  });
});

describe("transfers in the ledger", () => {
  const twoAccounts = [
    { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
    { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
  ];
  const expense = {
    _id: "t1",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
    accountId: "a1",
  };
  const move = {
    _id: "m1",
    date: "2026-08-06T00:00:00.000Z",
    from: "a2",
    to: "a1",
    amount: 50,
  };

  const show = async () => {
    renderPage();
    return screen.findByText("Lunch");
  };

  it("leaves a record of the move rather than swallowing it", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    await show();

    expect(screen.getByText(/DBS/, { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("$50.00")).toBeInTheDocument();
  });

  it("signs it neither way, because it moved no money in or out", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    await show();

    // The expense is signed; the transfer deliberately isn't. Each day now
    // carries its own net in the group header, so an amount string can appear
    // twice on the page — scope the signed check to the entry rows.
    const rows = screen.getAllByRole("listitem");
    expect(rows.some((r) => within(r).queryByText(/^−\$12\.00$/))).toBe(true);
    expect(screen.getByText("$50.00")).toBeInTheDocument();
  });

  it("hides transfers under the Expenses and Income filters", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    const user = userEvent.setup();
    await show();

    expect(screen.getByText("$50.00")).toBeInTheDocument();
    await user.click(
      within(screen.getByRole("group", { name: "Filter by type" })).getByRole(
        "button",
        { name: "Expenses" }
      )
    );
    expect(screen.queryByText("$50.00")).not.toBeInTheDocument();
    expect(screen.getByText("Lunch")).toBeInTheDocument();
  });

  // The transfer is the only entry on 6 Aug, so narrowing past it has to take
  // its date header with it. The presence boundary used to sit around the days
  // rather than inside them, which kept a filtered-out day mounted for as long
  // as its rows took to fade — every keystroke of a search left a row of
  // headers with nothing under them.
  it("takes the day header with it when a day stops matching", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    const user = userEvent.setup();
    await show();

    expect(screen.getByText("6 Aug")).toBeInTheDocument();
    await user.type(
      screen.getByRole("searchbox", { name: "Search transactions" }),
      "Lunch"
    );

    expect(screen.queryByText("6 Aug")).not.toBeInTheDocument();
    expect(screen.getByText("5 Aug")).toBeInTheDocument();
    expect(screen.getByText("Lunch")).toBeInTheDocument();
  });

  it("keeps a transfer visible from either account's filter", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [];
    mockTransfers = [move];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("$50.00");

    // The money left DBS and arrived in Trust, so it belongs to both.
    await pickAccount(user, "Trust");
    expect(screen.getByText("$50.00")).toBeInTheDocument();
    await pickAccount(user, "DBS");
    expect(screen.getByText("$50.00")).toBeInTheDocument();
  });

  it("deletes one and puts it back if the server refuses", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    removeTransfer.mockImplementation(() => Promise.reject(new Error("nope")));
    const closeWindow = holdUndoWindow();
    const user = userEvent.setup();
    await show();

    await user.click(screen.getByRole("button", { name: /Delete transfer of/ }));
    await waitFor(() => expect(screen.queryByText("$50.00")).not.toBeInTheDocument());
    closeWindow();
    expect(removeTransfer).toHaveBeenCalledWith("m1");
    expect(await screen.findByText("$50.00")).toBeInTheDocument();
    expect(errorToast).toHaveBeenCalledWith("Couldn't remove that transfer. Please try again.");
  });

  // ADR 0024: the same 10-second Undo an entry gets.
  const deleteMove = async (user) => {
    await user.click(screen.getByRole("button", { name: /Delete transfer of/ }));
    await waitFor(() => expect(screen.queryByText("$50.00")).not.toBeInTheDocument());
  };

  it("never sends a transfer delete that was undone", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await screen.findByText("Lunch");

    await deleteMove(user);
    act(() => showToast.mock.calls.at(-1)[0].action.onClick());
    expect(await screen.findByText("$50.00")).toBeInTheDocument();
    unmount();
    expect(removeTransfer).not.toHaveBeenCalled();
  });

  // Ticket 83: Undo lights the returned row, for a transfer as for an entry.
  // Reduced motion needs nothing extra: the tint is the same CSS animation
  // class an entry's is, and index.css shortens every animation under it.
  it("highlights a transfer that Undo brings back, as it does an entry", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await deleteMove(user);
    expect(document.querySelector(".animate-row-land")).toBeNull();
    act(() => showToast.mock.calls.at(-1)[0].action.onClick());

    const row = (await screen.findByText("$50.00")).closest("li");
    expect(row.querySelector(".animate-row-land")).not.toBeNull();
    expect(row.style.opacity).toBe("");
    // Only that one row is lit.
    expect(document.querySelectorAll(".animate-row-land")).toHaveLength(1);
  });

  it("sends a transfer delete still in its undo window when the page is left", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await screen.findByText("Lunch");

    await deleteMove(user);
    unmount();
    expect(removeTransfer).toHaveBeenCalledWith("m1");
    expect(removeTransaction).not.toHaveBeenCalled();
  });

  // ADR 0031: an Undo that can no longer undo anything leaves with the page.
  it.each([
    ["an entry", "Delete Lunch"],
    ["a transfer", /Delete transfer of/],
  ])("dismisses the Undo toast for %s when the page is left", async (_, name) => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    showToast.mockReturnValue(7);
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name }));
    expect(dismissToast).not.toHaveBeenCalled();
    unmount();
    expect(dismissToast).toHaveBeenCalledWith(7);
  });

  it("keeps a deleted transfer out when moving money reloads the ledger", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    mockTotals = {
      period: { start: "2026-08-01", end: "2026-08-31", savings: 0, funding: null },
      accounts: twoAccounts.map((a) => ({ ...a, income: 0, spent: 0 })),
      totals: { income: 0, spent: 0, net: 0, reserved: 0, leftToSpend: 0 },
    };
    const user = userEvent.setup();
    await show();
    await deleteMove(user);

    // The server still has the old one: its delete hasn't been sent yet.
    mockTransfers = [{ ...move, _id: "m2", amount: 7 }, move];
    await user.click(await screen.findByRole("button", { name: /2 accounts ·/ }));
    await user.click(screen.getByRole("button", { name: "Transfer" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Move Money" }));
    await enterAmount(user, sheet, "7");
    await user.click(screen.getByRole("button", { name: "Move Money" }));

    expect(await screen.findByText("$7.00")).toBeInTheDocument();
    expect(screen.queryByText("$50.00")).not.toBeInTheDocument();
  });

  // Ticket 77: an entry in its undo window is still on the server too.
  const moveMoneyAgain = async (user, amount = "7") => {
    // A sheet that is closing stays in the DOM until its animation ends, so
    // its buttons can be found one moment and gone the next. Start from none.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(await screen.findByRole("button", { name: /2 accounts ·/ }));
    await user.click(screen.getByRole("button", { name: "Transfer" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Move Money" }));
    await enterAmount(user, sheet, amount);
    await user.click(screen.getByRole("button", { name: "Move Money" }));
    expect(await screen.findByText(`$${amount}.00`)).toBeInTheDocument();
  };
  const totalsFor = () => ({
    period: { start: "2026-08-01", end: "2026-08-31", savings: 0, funding: null },
    accounts: twoAccounts.map((a) => ({ ...a, income: 0, spent: 0 })),
    totals: { income: 0, spent: 0, net: 0, reserved: 0, leftToSpend: 0 },
  });

  it("keeps a deleted entry out when moving money reloads the ledger", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    mockTotals = totalsFor();
    const user = userEvent.setup();
    await show();
    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());

    // The server still has it: the delete hasn't been sent yet.
    mockTransfers = [{ ...move, _id: "m2", amount: 7 }, move];
    await moveMoneyAgain(user);
    expect(screen.queryByText("Lunch")).not.toBeInTheDocument();

    // Undo after the reload brings back one copy.
    act(() => showToast.mock.calls.at(-1)[0].action.onClick());
    expect(await screen.findAllByText("Lunch")).toHaveLength(1);
    expect(removeTransaction).not.toHaveBeenCalled();
  });

  it("lets a refused entry delete back in after a reload", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    mockTransfers = [move];
    mockTotals = totalsFor();
    removeTransaction.mockImplementation(() => Promise.reject(new Error("nope")));
    const closeWindow = holdUndoWindow();
    const user = userEvent.setup();
    await show();
    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());
    closeWindow();
    expect(await screen.findAllByText("Lunch")).toHaveLength(1);
  });

  // Ticket 89: the row stays hidden while the delete is being sent too.
  describe("a reload while a delete is being sent", () => {
    const cases = [
      ["an entry", "Delete Lunch", "Lunch", () => removeTransaction, "Couldn't delete transaction. Please try again."],
      ["a transfer", /Delete transfer of \$50/, "$50.00", () => removeTransfer, "Couldn't remove that transfer. Please try again."],
    ];

    // Deletes, closes the undo window so the request is out but unanswered,
    // then moves money, which reloads a ledger that still holds the row.
    const reloadInFlight = async (name, sender) => {
      mockAccounts = twoAccounts;
      mockTransactions = [expense];
      mockTransfers = [move];
      mockTotals = totalsFor();
      let answer;
      sender().mockImplementation(
        () => new Promise((resolve, reject) => (answer = { resolve, reject }))
      );
      const closeWindow = holdUndoWindow();
      const user = userEvent.setup();
      await show();
      await user.click(screen.getByRole("button", { name }));
      closeWindow();
      expect(sender()).toHaveBeenCalled();
      mockTransfers = [{ ...move, _id: "m2", amount: 7 }, move];
      await moveMoneyAgain(user);
      return answer;
    };

    it.each(cases)("keeps %s's row hidden, and gone once the server agrees", async (_, name, text, sender) => {
      const answer = await reloadInFlight(name, sender);
      expect(screen.queryByText(text)).not.toBeInTheDocument();
      await act(async () => answer.resolve({}));
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    });

    // A reload asked before the server deleted the row can be answered after
    // the delete has succeeded, with the row still in it.
    it.each(cases)("keeps %s's row out of a late answer that still holds it", async (_, name, text, sender) => {
      const answer = await reloadInFlight(name, sender);
      await act(async () => answer.resolve({}));
      mockTransfers = [{ ...move, _id: "m3", amount: 9 }, ...mockTransfers];
      await moveMoneyAgain(userEvent.setup(), "9");
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    });

    it.each(cases)("brings %s's row back, once, when the server refuses", async (_, name, text, sender, message) => {
      const answer = await reloadInFlight(name, sender);
      await act(async () => answer.reject(new Error("nope")));
      expect(screen.getAllByText(text)).toHaveLength(1);
      expect(errorToast).toHaveBeenCalledWith(message);
    });

    it.each(cases)("brings %s's row back when the server is rate-limiting", async (_, name, text, sender, message) => {
      const answer = await reloadInFlight(name, sender);
      await act(async () => answer.reject({ response: { status: 429 } }));
      expect(screen.getAllByText(text)).toHaveLength(1);
      expect(errorToast).toHaveBeenCalledWith(message);
    });
  });

  // Ticket 89: leaving Transactions and coming back is a reload too, and the
  // delete may still be on its way (sent when its window closed, or on leaving).
  describe("coming back while a delete is being sent", () => {
    const cases = [
      ["an entry", "Delete Lunch", "Lunch", () => removeTransaction, "Couldn't delete transaction. Please try again."],
      ["a transfer", /Delete transfer of/, "$50.00", () => removeTransfer, "Couldn't remove that transfer. Please try again."],
    ];
    const leaveAndReturn = async (name, sender, { windowClosed }) => {
      mockAccounts = twoAccounts;
      mockTransactions = [expense, { ...expense, _id: "t2", description: "Bus" }];
      mockTransfers = [move];
      let answer;
      sender().mockImplementation(
        () => new Promise((resolve, reject) => (answer = { resolve, reject }))
      );
      const closeWindow = holdUndoWindow();
      const user = userEvent.setup();
      const first = renderPage();
      await screen.findByText("Bus");
      await user.click(screen.getByRole("button", { name }));
      if (windowClosed) closeWindow();
      first.unmount();
      expect(sender()).toHaveBeenCalledTimes(1);
      renderPage();
      await screen.findByText("Bus");
      return answer;
    };

    describe.each([
      ["when its window closed", true],
      ["on leaving", false],
    ])("sent %s", (_, windowClosed) => {
      it.each(cases)("keeps %s's row hidden, and gone once the server agrees", async (_, name, text, sender) => {
        const answer = await leaveAndReturn(name, sender, { windowClosed });
        expect(screen.queryByText(text)).not.toBeInTheDocument();
        await act(async () => answer.resolve({}));
        expect(screen.queryByText(text)).not.toBeInTheDocument();
      });

      it.each(cases)("brings %s's row back with the message when the server refuses", async (_, name, text, sender, message) => {
        const answer = await leaveAndReturn(name, sender, { windowClosed });
        await act(async () => answer.reject({ response: { status: 429 } }));
        expect(await screen.findAllByText(text)).toHaveLength(1);
        expect(errorToast).toHaveBeenCalledWith(message);
      });
    });
  });

  // Ticket 20: Account Activity sums the server's ledger, so it is asked again
  // once a delete has changed (or failed to change) what the server holds.
  describe("account totals after a delete", () => {
    const setup = async () => {
      mockAccounts = twoAccounts;
      mockTransactions = [expense];
      mockTransfers = [move];
      mockTotals = totalsFor();
      const closeWindow = holdUndoWindow();
      const user = userEvent.setup();
      const view = renderPage();
      await screen.findByText("Lunch");
      await screen.findByRole("button", { name: /2 accounts ·/ });
      await waitFor(() => expect(fetchTotals).toHaveBeenCalledTimes(1));
      return { user, closeWindow, ...view };
    };
    const asked = async (n) => waitFor(() => expect(fetchTotals).toHaveBeenCalledTimes(n));

    it.each([
      ["an entry", "Delete Lunch", () => removeTransaction],
      ["a transfer", /Delete transfer of/, () => removeTransfer],
    ])("asks again once %s's delete is sent, not before", async (_, name, sender) => {
      const { user, closeWindow } = await setup();
      await user.click(screen.getByRole("button", { name }));
      expect(fetchTotals).toHaveBeenCalledTimes(1);

      closeWindow();
      expect(sender()).toHaveBeenCalled();
      await asked(2);
    });

    it.each([
      ["an entry", "Delete Lunch", () => removeTransaction],
      ["a transfer", /Delete transfer of/, () => removeTransfer],
    ])("asks again when %s's delete is refused", async (_, name, sender) => {
      const { user, closeWindow } = await setup();
      sender().mockImplementation(() => Promise.reject(new Error("nope")));
      await user.click(screen.getByRole("button", { name }));
      closeWindow();
      await asked(2);
    });

    it.each([
      ["an entry", "Delete Lunch"],
      ["a transfer", /Delete transfer of/],
    ])("leaves the totals alone when %s's delete is undone", async (_, name) => {
      const { user } = await setup();
      await user.click(screen.getByRole("button", { name }));
      act(() => showToast.mock.calls.at(-1)[0].action.onClick());
      // (The held timer can't be cleared by Undo, so the window is not closed
      // here: nothing was sent, which is what is asserted.)
      expect(removeTransaction).not.toHaveBeenCalled();
      expect(removeTransfer).not.toHaveBeenCalled();
      expect(fetchTotals).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps every type filter on screen without scrolling", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    await show();

    // Scoped to the group: "Income" is also the name of the add button above.
    const group = screen.getByRole("group", { name: "Filter by type" });
    for (const label of ["All", "Expenses", "Income"]) {
      expect(within(group).getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("lists every account at once in the picker, however many there are", async () => {
    // Four accounts is where a chip row starts scrolling and the later ones
    // become invisible. A sheet shows all of them whatever the count.
    mockAccounts = [
      ...twoAccounts,
      { id: "a3", name: "Revolut", color: "#8a93a6", archived: false },
      { id: "a4", name: "Cash", color: "#9ca85b", archived: false },
    ];
    mockTransactions = [expense];
    const user = userEvent.setup();
    await show();

    await user.click(accountButton());
    const sheet = within(screen.getByRole("dialog"));
    for (const label of ["All Accounts", "Trust", "DBS", "Revolut", "Cash"]) {
      expect(sheet.getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("keeps deleting a deliberate button of its own, not a tap on the row", async () => {
    // The row opens the editor, so delete has to stay separate — one stray tap
    // must never be able to destroy an entry.
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    await show();

    expect(screen.getByRole("button", { name: "Edit Lunch" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Lunch" })).toBeInTheDocument();
  });

  it("shows which account is being filtered on the button itself", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [expense];
    const user = userEvent.setup();
    await show();

    expect(accountButton()).toHaveAccessibleName("Filter by Account");
    await pickAccount(user, "DBS");
    expect(accountButton()).toHaveAccessibleName(/Filtering by DBS/);
  });
});

// Correcting an entry, rather than deleting and retyping it. The sheet is the
// same one used for adding, so the risk isn't that editing fails loudly — it's
// that opening the editor quietly rewrites fields nobody touched.
describe("editing an entry", () => {
  const twoAccounts = [
    { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
    { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
  ];
  const expense = {
    _id: "t1",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
    accountId: null,
  };

  /** Tap the row and hand back the editor's scope. */
  const openEditor = async (user, row = expense) => {
    mockTransactions = [row];
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: `Edit ${row.description}` })
    );
    return within(screen.getByRole("dialog"));
  };

  const save = (user) =>
    user.click(screen.getByRole("button", { name: "Save Changes" }));

  it("opens on the entry as it stands", async () => {
    mockAccounts = twoAccounts;
    const user = userEvent.setup();
    const sheet = await openEditor(user, { ...expense, accountId: "a2" });

    expect(screen.getByRole("dialog", { name: "Edit Expense" })).toBeInTheDocument();
    expect(sheet.getByLabelText("Description")).toHaveValue("Lunch");
    // The hero reads the figure back signed, the way the ledger row will.
    expect(sheet.getByLabelText(/^Amount/)).toHaveTextContent("−$12.00");
    expect(sheet.getByLabelText("Date")).toHaveValue("2026-08-05");
    expect(sheet.getByRole("button", { name: /F & B/ })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(accountField(sheet)).toHaveAccessibleName(/Paid from: DBS/);
  });

  it("sends only the field that changed", async () => {
    const user = userEvent.setup();
    const sheet = await openEditor(user);

    await enterAmount(user, sheet, "8.5");
    await save(user);

    // Exact, not a subset: an edit that resends untouched fields is an edit
    // that can overwrite them with a stale copy.
    expect(updateTransaction).toHaveBeenCalledWith("t1", { amount: 8.5 });
  });

  it("costs no request at all when nothing was touched", async () => {
    const user = userEvent.setup();
    await openEditor(user);

    await save(user);

    expect(updateTransaction).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("tags a row logged before accounts existed", async () => {
    mockAccounts = twoAccounts;
    const user = userEvent.setup();
    const sheet = await openEditor(user);

    // Nothing is preselected — an untagged row stays untagged unless you say
    // otherwise, or opening the editor would silently tag your whole history.
    expect(accountField(sheet)).toHaveAccessibleName(/Paid from: no account/);

    await tagAccount(user, sheet, /DBS/);
    await save(user);

    expect(updateTransaction).toHaveBeenCalledWith("t1", { accountId: "a2" });
  });

  it("clears a tag out loud rather than by omission", async () => {
    mockAccounts = twoAccounts;
    const user = userEvent.setup();
    const sheet = await openEditor(user, { ...expense, accountId: "a2" });

    await tagAccount(user, sheet, /DBS/);
    await save(user);

    // Tapping the selected account deselects it. null, not undefined: an
    // absent key would leave the old tag in place.
    expect(updateTransaction).toHaveBeenCalledWith("t1", { accountId: null });
  });

  // The Categories sheet promises that entries filed under a deleted category
  // keep their label, and the ledger honours it. The editor used to contradict
  // it: the name was gone from the picker, so the row read as uncategorised.
  it("still shows a category you've since deleted", async () => {
    mockExpenseCategories = ["F & B", "Transport"];
    const user = userEvent.setup();
    const sheet = await openEditor(user, { ...expense, category: "Gym" });

    expect(sheet.getByRole("button", { name: "Gym" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // And leaving it alone still sends nothing about it.
    await user.clear(sheet.getByLabelText("Description"));
    await user.type(sheet.getByLabelText("Description"), "Dinner");
    await save(user);
    expect(updateTransaction).toHaveBeenCalledWith("t1", { description: "Dinner" });
  });

  it("still shows a tag pointing at an account you've since archived", async () => {
    mockAccounts = [
      twoAccounts[0],
      { id: "a9", name: "Closed", color: "#8a93a6", archived: true },
    ];
    const user = userEvent.setup();
    const sheet = await openEditor(user, { ...expense, accountId: "a9" });

    // It can't be chosen for anything new, but the row is tagged to it and
    // hiding that would read as untagged.
    expect(accountField(sheet)).toHaveAccessibleName(/Paid from: Closed/);

    await user.clear(sheet.getByLabelText("Description"));
    await user.type(sheet.getByLabelText("Description"), "Dinner");
    await save(user);

    expect(updateTransaction).toHaveBeenCalledWith("t1", { description: "Dinner" });
  });

  it("drops the row from the ledger when it's re-dated out of the period", async () => {
    const user = userEvent.setup();
    const sheet = await openEditor(user);

    fireEvent.change(sheet.getByLabelText("Date"), {
      target: { value: "2026-07-20" },
    });
    await save(user);

    expect(updateTransaction).toHaveBeenCalledWith("t1", { date: "2026-07-20" });
    // The ledger lists one period. Leaving the row on screen under a period it
    // no longer belongs to would be a lie about where the money went.
    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());
  });

  it("shows the corrected figures without a reload", async () => {
    const user = userEvent.setup();
    const sheet = await openEditor(user);

    await enterAmount(user, sheet, "8.5");
    await save(user);

    // The row and its day header both carry the corrected figure now.
    await screen.findAllByText(/^−\$8\.50$/);
    const rows = screen.getAllByRole("listitem");
    expect(rows.some((r) => within(r).queryByText(/^−\$8\.50$/))).toBe(true);
    // The balance summary above the ledger reads from the same list.
    expect(screen.getByText("Lunch")).toBeInTheDocument();
  });

  it("lets go of the row it was editing when the sheet closes", async () => {
    // The page used to carry its own Expense button, so this checked that
    // pressing it after an edit gave a blank form rather than the last row.
    // Adding now starts from the app-shell button, so what's left to pin is
    // the half that lives here: closing must drop `editing`, or the next open
    // would inherit it.
    const user = userEvent.setup();
    await openEditor(user);
    expect(screen.getByRole("dialog", { name: "Edit Expense" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close dialog" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    // A fresh arrival is an add, with nothing carried over.
    const sheet = await openExpenseSheet();
    expect(screen.getByRole("dialog", { name: "New Entry" })).toBeInTheDocument();
    expect(sheet.getByLabelText("Description")).toHaveValue("");
    // The hero shows an unset amount as a muted $0.00, with no sign on it.
    expect(sheet.getByLabelText(/^Amount/)).toHaveTextContent(/^\$0\.00$/);
  });
});

// Setting an entry to repeat, from the moment you realise it does. The trap
// here is double-posting: the entry being saved is this month's, so the rule
// must never also fire for the same day.
describe("repeating an entry as you add it", () => {
  const fillExpense = async (user, sheet) => {
    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.type(sheet.getByLabelText("Description"), "Rent");
    await enterAmount(user, sheet, "850");
  };

  // Dated the app's today, which this file pins (2026-08-12). It used to read
  // the real clock, back when the app's today did too; with the two apart, the
  // entry sheet rightly refuses a date past the app's today (ticket 27), and
  // `repeatPlan` clamps a start to that same pinned today.
  it("starts the rule after this entry, so the month isn't logged twice", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await fillExpense(user, sheet);
    fireEvent.change(sheet.getByLabelText("Date"), {
      target: { value: "2026-08-12" },
    });
    await user.click(sheet.getByRole("switch", { name: /Repeat Monthly/ }));
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    expect(addRule).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Rent",
        amount: 850,
        type: "expense",
        frequency: "monthly",
        dayOfMonth: 12,
        // Tomorrow, not today: today's entry is already in the ledger, and a
        // rule that also fired today would post it twice.
        startKey: "2026-08-13",
      })
    );
  });

  it("says which day and which month before you commit to it", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    fireEvent.change(sheet.getByLabelText("Date"), {
      target: { value: "2026-08-15" },
    });
    await user.click(sheet.getByRole("switch", { name: /Repeat Monthly/ }));

    expect(
      sheet.getByText("Adds this again on the 15th of each month, from September.")
    ).toBeInTheDocument();
  });

  it("warns about short months only when the day is late enough to shift", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("switch", { name: /Repeat Monthly/ }));
    fireEvent.change(sheet.getByLabelText("Date"), {
      target: { value: "2026-08-15" },
    });
    expect(sheet.queryByText(/Shorter months/)).not.toBeInTheDocument();

    fireEvent.change(sheet.getByLabelText("Date"), {
      target: { value: "2026-08-31" },
    });
    expect(sheet.getByText(/Shorter months use their last day/)).toBeInTheDocument();
  });

  it("adds the entry and nothing else when the box is left alone", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await fillExpense(user, sheet);
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    expect(addTransaction).toHaveBeenCalled();
    expect(addRule).not.toHaveBeenCalled();
  });

  it("keeps the entry when the rule can't be saved", async () => {
    addRule.mockRejectedValue({ response: { data: { message: "nope" } } });
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await fillExpense(user, sheet);
    await user.click(sheet.getByRole("switch", { name: /Repeat Monthly/ }));
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    // The expense was what was asked for; the repeat was a convenience on top.
    expect(addTransaction).toHaveBeenCalled();
    expect(await screen.findByText("Rent")).toBeInTheDocument();
  });

  it("isn't offered when correcting an entry that has already happened", async () => {
    mockTransactions = [
      {
        _id: "t1",
        date: "2026-08-05T00:00:00.000Z",
        type: "expense",
        amount: 12,
        category: "F & B",
        description: "Lunch",
        accountId: null,
      },
    ];
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Edit Lunch" }));

    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.queryByRole("switch", { name: /Repeat Monthly/ })).not.toBeInTheDocument();
  });
});

// Rows a repeating rule wrote. Nobody typed them, so they have to be marked;
// and deleting one is how a single odd month is skipped, so the page has to say
// that the rule itself carries on.
describe("entries a repeating rule wrote", () => {
  const rent = {
    _id: "t9",
    date: "2026-08-01T00:00:00.000Z",
    type: "expense",
    amount: 800,
    category: "F & B",
    description: "Rent",
    accountId: null,
    recurringId: "r1",
    dueKey: "2026-08-01",
  };
  const monthly = { id: "r1", description: "Rent", frequency: "monthly", paused: false };

  it("names how often the entry repeats", async () => {
    mockRules = [monthly];
    mockTransactions = [rent];
    renderPage();
    expect(await screen.findByText("Monthly")).toBeInTheDocument();
  });

  it("still marks the entry once its rule has been deleted", async () => {
    mockTransactions = [rent];
    renderPage();
    expect(await screen.findByText("Repeats")).toBeInTheDocument();
  });

  it("marks nothing a person typed", async () => {
    mockRules = [monthly];
    mockTransactions = [{ ...rent, recurringId: null, dueKey: null }];
    renderPage();
    await screen.findByRole("button", { name: "Edit Rent" });
    expect(screen.queryByText("Monthly")).not.toBeInTheDocument();
  });

  it("says in the editor that a change is this one only", async () => {
    mockTransactions = [rent];
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Edit Rent" }));
    expect(
      within(screen.getByRole("dialog")).getByText(/only affects this one/)
    ).toBeInTheDocument();
  });

  it("says the rule carries on when one is deleted", async () => {
    mockRules = [monthly];
    mockTransactions = [rent];
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Delete Rent" }));
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Deleted this one. Rent still repeats next month.",
      })
    );
  });

  it("only promises a next one when a next one is coming", () => {
    expect(deletedMessage(rent, [{ ...monthly, frequency: "weekly" }])).toBe(
      "Deleted this one. Rent still repeats next week."
    );
    // Paused, or the rule is gone: nothing is still repeating to mention.
    expect(deletedMessage(rent, [{ ...monthly, paused: true }])).toBe("Transaction deleted");
    expect(deletedMessage(rent, [])).toBe("Transaction deleted");
    expect(deletedMessage({ ...rent, recurringId: null }, [monthly])).toBe(
      "Transaction deleted"
    );
  });
});

// A shared bill: the whole meal went out of one account, and friends paid part
// of it back into another. The ledger and the budget count only your share.
describe("money paid back on a shared bill", () => {
  const twoAccounts = [
    { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
    { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
  ];
  const dinner = {
    _id: "t7",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12.8,
    category: "F & B",
    description: "Group dinner",
    accountId: "a1",
    paidBack: 5.9,
    paidBackAccountId: "a2",
  };

  /** Type a figure on the keypad the paid-back field opens. */
  const enterPaidBack = async (user, sheet, keys) => {
    await user.click(sheet.getByRole("button", { name: /^Paid back by friends/ }));
    for (const key of String(keys)) {
      await user.click(
        screen.getByRole("button", { name: key === "." ? "Decimal point" : key })
      );
    }
    await user.click(screen.getByRole("button", { name: /^Use/ }));
  };

  it("lists your share, and says what it was a share of", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [dinner];
    renderPage();

    const row = await screen.findByRole("button", { name: "Edit Group dinner" });
    expect(row).toHaveTextContent("−$6.90");
    expect(row).toHaveTextContent("$5.90 of $12.80 paid back");
  });

  it("says when a bill came back in full", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [{ ...dinner, paidBack: 12.8 }];
    renderPage();

    const row = await screen.findByRole("button", { name: "Edit Group dinner" });
    expect(row).toHaveTextContent("−$0.00");
    expect(row).toHaveTextContent("$12.80 paid back in full");
  });

  it("sends the repayment and where it went with a new expense", async () => {
    mockAccounts = twoAccounts;
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await enterAmount(user, sheet, "12.8");
    await enterPaidBack(user, within(screen.getByRole("dialog")), "5.9");
    const form = within(screen.getByRole("dialog"));
    expect(form.getByText(/Your share is/)).toHaveTextContent("Your share is $6.90");

    await user.click(form.getByRole("button", { name: /^Paid into: no account/ }));
    await user.click(
      within(form.getByRole("group", { name: "Paid into" })).getByRole("button", { name: /DBS/ })
    );
    await user.click(form.getByRole("button", { name: "Add Expense" }));

    expect(submitted()).toMatchObject({
      amount: 12.8,
      paidBack: 5.9,
      paidBackAccountId: "a2",
    });
  });

  it("leaves it out entirely when nothing was paid back", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await enterAmount(user, sheet, "8");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Add Expense" })
    );
    expect(submitted()).not.toHaveProperty("paidBack");
  });

  it("takes a repayment of the whole bill", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await enterAmount(user, sheet, "10");
    await enterPaidBack(user, within(screen.getByRole("dialog")), "10");
    const form = within(screen.getByRole("dialog"));
    expect(form.getByText(/Paid back in full/)).toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Add Expense" }));

    expect(submitted()).toMatchObject({ amount: 10, paidBack: 10 });
  });

  it("takes a repayment bigger than the bill, and counts the extra as income", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await enterAmount(user, sheet, "10");
    await enterPaidBack(user, within(screen.getByRole("dialog")), "12");
    const form = within(screen.getByRole("dialog"));
    expect(form.getByText(/the extra/)).toHaveTextContent(
      "Your budget doesn't count it, and the extra $2.00 counts as income."
    );
    await user.click(form.getByRole("button", { name: "Add Expense" }));

    expect(submitted()).toMatchObject({ amount: 10, paidBack: 12 });
  });

  it("lists a bill paid back with extra as what it brought in", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [{ ...dinner, paidBack: 20 }];
    renderPage();

    const row = await screen.findByRole("button", { name: "Edit Group dinner" });
    expect(row).toHaveTextContent("+$7.20");
    expect(row).toHaveTextContent("$20.00 back on $12.80");
  });

  it("isn't offered on income", async () => {
    renderPage({ openAdd: "income" });
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.queryByRole("button", { name: /^Paid back by friends/ })).not.toBeInTheDocument();
  });

  it("adds a repayment to a meal logged days ago, sending only that", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [{ ...dinner, paidBack: 0, paidBackAccountId: null }];
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Edit Group dinner" }));

    await enterPaidBack(user, within(screen.getByRole("dialog")), "5.9");
    const form = within(screen.getByRole("dialog"));
    await user.click(form.getByRole("button", { name: /^Paid into: no account/ }));
    await user.click(
      within(form.getByRole("group", { name: "Paid into" })).getByRole("button", { name: /DBS/ })
    );
    await user.click(form.getByRole("button", { name: "Save Changes" }));

    expect(updateTransaction).toHaveBeenCalledWith("t7", {
      paidBack: 5.9,
      paidBackAccountId: "a2",
    });
  });

  it("clears it with Remove", async () => {
    mockAccounts = twoAccounts;
    mockTransactions = [dinner];
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Edit Group dinner" }));

    const sheet = within(screen.getByRole("dialog"));
    await user.click(sheet.getByRole("button", { name: "Remove" }));
    await user.click(sheet.getByRole("button", { name: "Save Changes" }));

    expect(updateTransaction).toHaveBeenCalledWith("t7", { paidBack: 0 });
  });
});

// The entry is logged on Transactions, but the figure it moves is on Home. So
// the confirmation carries it: what's left of today, in the streak card's words.
describe("what an entry did to today", () => {
  const today = (over) => ({
    periodStatus: "active",
    hasIncome: true,
    overspentBy: 0,
    today: { spent: 12.6, budget: 40, remaining: 27.4, within: true },
    ...over,
  });

  const addFour = async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();
    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await enterAmount(user, sheet, "4");
    await user.click(screen.getByRole("button", { name: "Add Expense" }));
  };

  it("says what's left to spend today", async () => {
    fetchStreak.mockResolvedValue(today());
    await addFour();
    await waitFor(() =>
      expect(successToast).toHaveBeenCalledWith(
        "Added −$4.00 · $27.40 left today"
      )
    );
  });

  it("warns when the entry took today over its budget", async () => {
    fetchStreak.mockResolvedValue(
      today({ today: { spent: 43.2, budget: 40, remaining: -3.2, within: false } })
    );
    await addFour();
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({
        message: "Added −$4.00 · $3.20 over today",
        variant: "warning",
      })
    );
  });

  it("leaves the budget out once the whole period is overspent", async () => {
    fetchStreak.mockResolvedValue(today({ overspentBy: 80 }));
    await addFour();
    await waitFor(() => expect(successToast).toHaveBeenCalledWith("Added −$4.00 · F & B"));
  });

  it("still confirms the entry when the budget can't be fetched", async () => {
    await addFour();
    await waitFor(() => expect(successToast).toHaveBeenCalledWith("Added −$4.00 · F & B"));
  });
});

// Saving doesn't wait for the server: the row is in and the sheet is gone on
// the tap. What has to hold is the other half — a save that fails afterwards
// loses nothing, and a row the server hasn't confirmed can't be acted on.
describe("saving without waiting", () => {
  /** A promise the test settles by hand, standing in for a slow server. */
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
  const refused = { response: { data: { message: "The server said no." } } };

  const fillLunch = async (user) => {
    const sheet = await openExpenseSheet();
    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    await user.type(sheet.getByLabelText("Description"), "Chicken rice");
    await enterAmount(user, sheet, "4");
    return sheet;
  };

  it("puts the row in and closes the sheet before the server answers", async () => {
    const server = deferred();
    addTransaction.mockReturnValue(server.promise);
    const user = userEvent.setup();
    await fillLunch(user);
    await user.click(screen.getByRole("button", { name: "Add Expense" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Chicken rice")).toBeInTheDocument();
    // Nothing to delete or edit by until the server gives it an id.
    expect(screen.getByRole("button", { name: "Delete Chicken rice" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit Chicken rice" })).toBeDisabled();

    server.resolve({ ...submitted(), _id: "t9", date: "2026-08-12T00:00:00.000Z" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Delete Chicken rice" })).toBeEnabled()
    );
  });

  it("takes the row back out and reopens on the draft when the save fails", async () => {
    const server = deferred();
    addTransaction.mockReturnValue(server.promise);
    const user = userEvent.setup();
    await fillLunch(user);
    await user.click(screen.getByRole("button", { name: "Add Expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    server.reject(refused);

    // The sheet opens a render before it's reseeded on the draft and the
    // reason (AddTransactionSheet does that in an effect), so wait for the
    // reason instead of reading the sheet the moment it appears. Reading it
    // straight away failed now and then on a busy machine.
    const sheet = within(await screen.findByRole("dialog"));
    expect(await sheet.findByText("The server said no.")).toBeInTheDocument();
    expect(sheet.getByLabelText("Description")).toHaveValue("Chicken rice");
    expect(sheet.getByLabelText(/^Amount/)).toHaveTextContent("−$4.00");
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("shows a write-limit refusal (429) as a toast, and reopens on what was typed", async () => {
    const server = deferred();
    addTransaction.mockReturnValue(server.promise);
    const user = userEvent.setup();
    await fillLunch(user);
    await user.click(screen.getByRole("button", { name: "Add Expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const message = "You've reached the limit of 5,000 stored entries. Delete some to add more.";
    server.reject({ response: { status: 429, data: { message } } });

    const sheet = within(await screen.findByRole("dialog"));
    await waitFor(() => expect(sheet.getByLabelText("Description")).toHaveValue("Chicken rice"));
    expect(sheet.getByLabelText(/^Amount/)).toHaveTextContent("−$4.00");
    expect(errorToast).toHaveBeenCalledWith(message);
    // The toast says it; the sheet doesn't repeat it.
    expect(sheet.queryByText(message)).not.toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("doesn't reopen over a sheet already in use, and says what to redo", async () => {
    mockTransactions = [
      {
        _id: "t1",
        date: "2026-08-05T00:00:00.000Z",
        type: "expense",
        amount: 12,
        category: "Transport",
        description: "Bus",
        accountId: null,
      },
    ];
    const server = deferred();
    addTransaction.mockReturnValue(server.promise);
    const user = userEvent.setup();
    await fillLunch(user);
    await user.click(screen.getByRole("button", { name: "Add Expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Already fixing another entry when the first one fails.
    await user.click(screen.getByRole("button", { name: "Edit Bus" }));
    server.reject(refused);

    await waitFor(() =>
      expect(errorToast).toHaveBeenCalledWith(
        "Couldn't save −$4.00 · F & B. Please add it again."
      )
    );
    const editor = within(screen.getByRole("dialog", { name: "Edit Expense" }));
    expect(editor.getByLabelText("Description")).toHaveValue("Bus");
    expect(screen.queryByText("Chicken rice")).not.toBeInTheDocument();
  });

  it("puts an edited row back as it was when the change is refused", async () => {
    const lunch = {
      _id: "t1",
      date: "2026-08-05T00:00:00.000Z",
      type: "expense",
      amount: 12,
      category: "F & B",
      description: "Lunch",
      accountId: null,
    };
    mockTransactions = [lunch];
    const server = deferred();
    updateTransaction.mockReturnValue(server.promise);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Edit Lunch" }));
    const sheet = within(screen.getByRole("dialog"));
    await user.clear(sheet.getByLabelText("Description"));
    await user.type(sheet.getByLabelText("Description"), "Dinner");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    // The change shows at once...
    expect(await screen.findByText("Dinner")).toBeInTheDocument();
    server.reject(refused);

    // ...and is undone in the ledger, but not in the editor it reopens. As in
    // the test above, the reason arrives a render after the sheet does.
    const editor = within(await screen.findByRole("dialog", { name: "Edit Expense" }));
    expect(await editor.findByText("The server said no.")).toBeInTheDocument();
    expect(editor.getByLabelText("Description")).toHaveValue("Dinner");
    expect(screen.getByRole("button", { name: "Edit Lunch" })).toBeInTheDocument();
  });
});

// Each day of the ledger heads itself with its date and its net. Pinned before
// the grouping moved out of the page into lib/ledger.js.
describe("days in the ledger", () => {
  const row = (over) => ({
    _id: over.description,
    type: "expense",
    category: "F & B",
    ...over,
  });
  const header = (label) => screen.getByText(label).closest("header");

  it("names today and yesterday, and dates the days before", async () => {
    mockTransactions = [
      row({ description: "Lunch", amount: 4, date: "2026-08-12T00:00:00.000Z" }),
      row({ description: "Bus", amount: 2, date: "2026-08-11T00:00:00.000Z" }),
      row({ description: "Snacks", amount: 3, date: "2026-08-03T00:00:00.000Z" }),
    ];
    renderPage();
    await screen.findByText("Lunch");

    expect(screen.getByText("Today · 12 Aug")).toBeInTheDocument();
    expect(screen.getByText("Yesterday · 11 Aug")).toBeInTheDocument();
    expect(screen.getByText("3 Aug")).toBeInTheDocument();
  });

  it("heads a day with its net: income less what was spent", async () => {
    mockTransactions = [
      row({ description: "Allowance", type: "income", category: "Allowance", amount: 50, date: "2026-08-05T00:00:00.000Z" }),
      row({ description: "Lunch", amount: 12, date: "2026-08-05T00:00:00.000Z" }),
      row({ description: "Dinner", amount: 30, paidBack: 20, date: "2026-08-04T00:00:00.000Z" }),
      row({ description: "Refund", type: "income", category: "Allowance", amount: 9, date: "2026-08-03T00:00:00.000Z" }),
      row({ description: "Coffee", amount: 9, date: "2026-08-03T00:00:00.000Z" }),
    ];
    renderPage();
    await screen.findByText("Lunch");

    expect(within(header("5 Aug")).getByText("+$38.00")).toBeInTheDocument();
    // Your share, not the whole bill.
    expect(within(header("4 Aug")).getByText("−$10.00")).toBeInTheDocument();
    expect(within(header("3 Aug")).getByText("$0.00")).toBeInTheDocument();
  });

  // Ticket 97 (ADR 0035): at large text a huge net takes its own line, whole.
  // jsdom has no layout; the measured widths are in the ticket's report.
  it("lets a huge net drop to its own line without breaking or being cut", async () => {
    mockTransactions = [
      row({ description: "Windfall", type: "income", category: "Allowance", amount: 1e9, date: "2026-08-05T00:00:00.000Z" }),
    ];
    renderPage();
    await screen.findByText("Windfall");

    const total = within(header("5 Aug")).getByText("+$1,000,000,000.00");
    expect(header("5 Aug")).toHaveClass("flex-wrap");
    expect(total).toHaveClass("ml-auto", "whitespace-nowrap");
    expect(total).not.toHaveClass("truncate");
  });

  it("shows a dash for a day with nothing but a transfer", async () => {
    mockAccounts = [
      { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
      { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
    ];
    mockTransactions = [row({ description: "Lunch", amount: 4, date: "2026-08-05T00:00:00.000Z" })];
    mockTransfers = [{ _id: "m1", date: "2026-08-06T00:00:00.000Z", from: "a2", to: "a1", amount: 50 }];
    renderPage();
    await screen.findByText("Lunch");

    expect(within(header("6 Aug")).getByText("—")).toBeInTheDocument();
  });

  it("lists the newest day first", async () => {
    mockTransactions = [
      row({ description: "Old", amount: 1, date: "2026-08-02T00:00:00.000Z" }),
      row({ description: "New", amount: 1, date: "2026-08-09T00:00:00.000Z" }),
    ];
    renderPage();
    await screen.findByText("Old");

    const labels = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(labels).toEqual(["9 Aug", "2 Aug"]);
  });
});

// The trash button on a row: out at once, with ten seconds to take it back.
// Pinned when the row moved into LedgerRow, which hands the delete back up.
describe("deleting an entry", () => {
  const lunch = {
    _id: "t1",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
  };

  it("takes the row out and offers an undo that puts it back", async () => {
    mockTransactions = [lunch];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));

    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());
    const toast = showToast.mock.calls.at(-1)[0];
    expect(toast).toMatchObject({
      message: "Transaction deleted",
      variant: "info",
      duration: 10000,
      action: { label: "Undo" },
    });

    act(() => toast.action.onClick());
    expect(await screen.findByText("Lunch")).toBeInTheDocument();
  });

  it("sends the delete once the undo window closes", async () => {
    mockTransactions = [lunch];
    const closeWindow = holdUndoWindow();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    expect(removeTransaction).not.toHaveBeenCalled();
    closeWindow();
    expect(removeTransaction).toHaveBeenCalledWith("t1");
  });

  it("puts the row back and says so when the server refuses the delete", async () => {
    mockTransactions = [lunch];
    removeTransaction.mockImplementation(() => Promise.reject(new Error("offline")));
    const closeWindow = holdUndoWindow();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());
    closeWindow();
    expect(await screen.findByText("Lunch")).toBeInTheDocument();
    expect(errorToast).toHaveBeenCalledWith("Couldn't delete transaction. Please try again.");
  });

  it("sends a delete still in its undo window when the page is left", async () => {
    mockTransactions = [lunch];
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    unmount();
    expect(removeTransaction).toHaveBeenCalledWith("t1");
  });

  it("never sends a delete that was undone", async () => {
    mockTransactions = [lunch];
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    act(() => showToast.mock.calls.at(-1)[0].action.onClick());
    await screen.findByText("Lunch");
    unmount();
    expect(removeTransaction).not.toHaveBeenCalled();
  });

  it("says the rule carries on, for a row a rule wrote", async () => {
    mockRules = [{ id: "r1", description: "Rent", frequency: "monthly", paused: false }];
    mockTransactions = [{ ...lunch, description: "Rent", recurringId: "r1" }];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Rent");

    await user.click(screen.getByRole("button", { name: "Delete Rent" }));
    expect(showToast.mock.calls.at(-1)[0].message).toBe(
      "Deleted this one. Rent still repeats next month."
    );
  });
});

// Ticket 55 (K2): after a delete from the keyboard focus moves to a row, not the
// page body, and Undo is a Tab away.
describe("deleting from the keyboard", () => {
  const entry = (id, description, day) => ({
    _id: id,
    date: `2026-08-${day}T00:00:00.000Z`,
    type: "expense",
    amount: 5,
    category: "F & B",
    description,
  });
  // Newest first: Dinner, Lunch, Coffee.
  const three = [entry("t3", "Dinner", "07"), entry("t2", "Lunch", "06"), entry("t1", "Coffee", "05")];
  const rowOf = (name) => screen.getByRole("button", { name }).closest("li");

  // Keyboard activation: focus the bin and press Enter, which is a click with
  // no pointer behind it (detail 0), as a browser dispatches it.
  const pressBin = async (user, name) => {
    act(() => screen.getByRole("button", { name }).focus());
    await user.keyboard("{Enter}");
  };

  it("moves focus to the next row", async () => {
    mockTransactions = three;
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await pressBin(user, "Delete Lunch");
    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(rowOf("Delete Coffee"));
  });

  it("moves focus to the previous row when the last was deleted", async () => {
    mockTransactions = three;
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Coffee");

    await pressBin(user, "Delete Coffee");
    await waitFor(() => expect(screen.queryByText("Coffee")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(rowOf("Delete Lunch"));
  });

  it("falls back to the page heading when it was the only row", async () => {
    mockTransactions = [entry("t1", "Coffee", "05")];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Coffee");

    await pressBin(user, "Delete Coffee");
    await waitFor(() => expect(screen.queryByText("Coffee")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Transactions" }));
  });

  it("does the same for a transfer's bin", async () => {
    mockAccounts = [
      { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
      { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
    ];
    mockTransactions = [entry("t1", "Coffee", "05")];
    mockTransfers = [{ _id: "m1", date: "2026-08-06T00:00:00.000Z", from: "a2", to: "a1", amount: 50 }];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Coffee");

    await pressBin(user, /Delete transfer of/);
    await waitFor(() => expect(screen.queryByText("$50.00")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(rowOf("Delete Coffee"));
  });

  it("leaves focus alone for a mouse click", async () => {
    mockTransactions = three;
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());
    expect(rowOf("Delete Coffee")).not.toBe(document.activeElement);
    expect(document.activeElement).toBe(document.body);
  });

  it("takes one Tab from there to Undo, and Undo returns focus to the row", async () => {
    mockTransactions = three;
    showToast.mockReturnValue(7);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await pressBin(user, "Delete Lunch");
    await waitFor(() => expect(screen.queryByText("Lunch")).not.toBeInTheDocument());
    const opts = showToast.mock.calls.at(-1)[0];
    // The real toast, fed what the page asked for.
    const toast = render(
      <ToastViewport toasts={[{ id: 7, variant: "info", message: opts.message, action: opts.action }]} onDismiss={vi.fn()} />
    );
    expect(document.activeElement).toBe(rowOf("Delete Coffee"));

    await user.tab();
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(document.activeElement).toBe(undo);

    await user.keyboard("{Enter}");
    toast.unmount();
    const lunch = await screen.findByText("Lunch");
    expect(document.activeElement).toBe(lunch.closest("li"));
    expect(removeTransaction).not.toHaveBeenCalled();
  });

  it("puts focus on a transfer that Undo brings back", async () => {
    mockAccounts = [
      { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
      { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
    ];
    mockTransactions = [entry("t1", "Coffee", "05")];
    mockTransfers = [{ _id: "m1", date: "2026-08-06T00:00:00.000Z", from: "a2", to: "a1", amount: 50 }];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Coffee");

    await pressBin(user, /Delete transfer of/);
    await waitFor(() => expect(screen.queryByText("$50.00")).not.toBeInTheDocument());
    act(() => showToast.mock.calls.at(-1)[0].action.onClick({ keyboard: true }));
    const back = await screen.findByText("$50.00");
    expect(document.activeElement).toBe(back.closest("li"));
  });

  it("leaves focus alone when Undo is clicked", async () => {
    mockTransactions = three;
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await user.click(screen.getByRole("button", { name: "Delete Lunch" }));
    act(() => showToast.mock.calls.at(-1)[0].action.onClick({ keyboard: false }));
    const back = await screen.findByText("Lunch");
    expect(document.activeElement).not.toBe(back.closest("li"));
  });
});

// Which tip the entry sheet asks the tour provider for. Pinned when the
// choosing moved out of the sheet into a hook of its own.
describe("the entry sheet's tip", () => {
  const lunch = {
    _id: "t1",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
  };
  let seen;
  let tour;
  beforeEach(() => {
    seen = new Set();
    tour = {
      available: true,
      off: false,
      running: null,
      isDone: (id) => seen.has(id),
      has: () => false,
      mark: vi.fn(),
      request: vi.fn(),
      release: vi.fn(),
      start: vi.fn(),
      replay: vi.fn(),
      setOff: vi.fn(),
      registerQuest: () => () => {},
    };
  });
  const asked = () =>
    tour.request.mock.calls.map(([id]) => id).filter((id) => String(id).startsWith("entry."));
  const renderWithTour = async (state) => {
    const { TourContext } = await import("@/tour/TourProvider");
    render(
      <TourContext.Provider value={tour}>
        <MemoryRouter initialEntries={[{ pathname: "/transactions", state }]}>
          <AddEntryProvider><TransactionsPage /></AddEntryProvider>
        </MemoryRouter>
      </TourContext.Provider>
    );
  };

  it("asks for the first tip not seen yet as the sheet opens to add", async () => {
    await renderWithTour({ openAdd: "expense" });
    await screen.findByRole("dialog");
    await waitFor(() => expect(asked()).toEqual(["entry.paid-back"]));
  });

  it("skips paid back when adding income", async () => {
    await renderWithTour({ openAdd: "income" });
    await screen.findByRole("dialog");
    await waitFor(() => expect(asked()).toEqual(["entry.repeat"]));
  });

  it("holds the same tip until the sheet closes, even once it's been seen", async () => {
    const user = userEvent.setup();
    await renderWithTour({ openAdd: "expense" });
    const sheet = within(await screen.findByRole("dialog"));
    await waitFor(() => expect(asked()).toEqual(["entry.paid-back"]));

    seen.add("entry.paid-back");
    await user.type(sheet.getByLabelText("Description"), "Chicken rice");
    expect(asked()).toEqual(["entry.paid-back"]);
  });

  it("lets the tip go while the keypad covers the form", async () => {
    const user = userEvent.setup();
    await renderWithTour({ openAdd: "expense" });
    const sheet = within(await screen.findByRole("dialog"));
    await waitFor(() => expect(asked()).toEqual(["entry.paid-back"]));

    await user.click(sheet.getByLabelText(/^Amount/));
    expect(tour.release).toHaveBeenCalledWith("entry.paid-back");
  });

  it("asks for none while editing", async () => {
    mockTransactions = [lunch];
    const user = userEvent.setup();
    await renderWithTour();
    await user.click(await screen.findByRole("button", { name: "Edit Lunch" }));
    await screen.findByRole("dialog");
    expect(asked()).toEqual([]);
  });
});

// Every problem lights up at once, rather than one refused submit at a time.
// Pinned when the checks moved out of the sheet into lib/entryDraft.js.
describe("checking an entry before it's sent", () => {
  it("names every missing field together", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();

    await user.click(screen.getByRole("button", { name: "Enter an Amount" }));
    expect(sheet.getByText("Choose a category.")).toBeInTheDocument();
    expect(sheet.getByText("Enter an amount greater than $0.")).toBeInTheDocument();
    expect(addTransaction).not.toHaveBeenCalled();
  });

  it("refuses a date that isn't one", async () => {
    const user = userEvent.setup();
    const sheet = await openExpenseSheet();
    await enterAmount(user, sheet, "4");
    await user.click(sheet.getByRole("button", { name: /F & B/ }));
    fireEvent.change(sheet.getByLabelText("Date"), { target: { value: "" } });

    await user.click(screen.getByRole("button", { name: "Add Expense" }));
    expect(sheet.getByText("Choose a valid date.")).toBeInTheDocument();
    expect(addTransaction).not.toHaveBeenCalled();
  });
});

// A search or filter that leaves nothing: say what was looked for, and offer
// the way back. Pinned before the page's list states were split up.
describe("when nothing matches", () => {
  const lunch = {
    _id: "t1",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
  };

  it("quotes the search, and clears it with Clear Filters", async () => {
    mockTransactions = [lunch];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    await user.type(screen.getByRole("searchbox", { name: "Search transactions" }), " zzz ");
    expect(screen.getByText("No transactions match “zzz”.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(screen.getByText("Lunch")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search transactions" })).toHaveValue("");
  });

  it("names the type and the period for an empty filter", async () => {
    mockTransactions = [lunch];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");

    const types = within(screen.getByRole("group", { name: "Filter by type" }));
    await user.click(types.getByRole("button", { name: "Income" }));
    expect(screen.getByText("No income this month.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(screen.getByText("Lunch")).toBeInTheDocument();
  });
});

describe("when the budget period isn't known", () => {
  const was = { ...mockPeriod };
  const guess = (failed) =>
    Object.assign(mockPeriod, { current: null, noun: "period", unknown: true, failed });
  afterEach(() => Object.assign(mockPeriod, was, { unknown: false, failed: false }));
  const lunchRow = {
    _id: "t9",
    date: "2026-08-11T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
  };

  it("says it couldn't load, not that no period is running", async () => {
    guess(true);
    renderPage();
    expect(await screen.findByText(/Budget Period Couldn't Load/)).toBeInTheDocument();
    expect(screen.queryByText(/No Budget Period Running/)).not.toBeInTheDocument();
  });

  // ADR 0011: a calendar month isn't the period, so the ledger shows nothing.
  it.each([
    ["an empty ledger", []],
    ["entries this calendar month", [lunchRow]],
  ])("shows one retry, no rows and no empty line, with %s", async (_, rows) => {
    const refresh = vi.fn();
    guess(true);
    mockPeriod.refresh = refresh;
    const [user, before] = [mockUser, mockTransactions];
    mockUser = { savingsByMonth: {}, newUser: false };
    mockTransactions = rows;
    renderPage();
    expect(await screen.findAllByText("Couldn't Load Your Budget Period")).toHaveLength(1);
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByText("Lunch")).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing logged|no entries yet/i)).not.toBeInTheDocument();
    await (await import("@testing-library/user-event")).default
      .setup()
      .click(screen.getByRole("button", { name: "Try Again" }));
    expect(refresh).toHaveBeenCalled();
    mockUser = user;
    mockTransactions = before;
  });

  it("lists the period's entries once it loads", async () => {
    guess(true);
    mockTransactions = [lunchRow];
    const tree = () => (
      <MemoryRouter>
        <AddEntryProvider><TransactionsPage /></AddEntryProvider>
      </MemoryRouter>
    );
    const { rerender } = render(tree());
    await screen.findByText("Couldn't Load Your Budget Period");
    Object.assign(mockPeriod, was, { unknown: false, failed: false });
    rerender(tree());
    expect(await screen.findByText("Lunch")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't Load Your Budget Period")).not.toBeInTheDocument();
  });

  it("claims nothing about the window while it loads", async () => {
    guess(false);
    renderPage();
    await screen.findByRole("heading", { name: "Transactions" });
    expect(screen.queryByText(/No Budget Period Running/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing logged|no entries yet/i)).not.toBeInTheDocument();
  });
});

describe("the filter bar", () => {
  const lunch = {
    _id: "t1",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
  };

  it("keeps the search's name while the placeholder is just Search", async () => {
    mockTransactions = [lunch];
    renderPage();
    await screen.findByText("Lunch");

    const search = screen.getByRole("searchbox", { name: "Search transactions" });
    expect(search).toHaveAttribute("placeholder", "Search");
  });

  it("keeps the account filter inside the search field, leaving it the full width", async () => {
    mockAccounts = [
      { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
      { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
    ];
    mockTransactions = [lunch];
    renderPage();
    await screen.findByText("Lunch");

    const filter = screen.getByRole("button", { name: "Filter by Account" });
    expect(filter.closest('[data-tour="tx.search"]')).not.toBeNull();
  });

  it("says which type pill is selected", async () => {
    mockTransactions = [lunch];
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Lunch");
    const types = within(screen.getByRole("group", { name: "Filter by type" }));
    const pressed = () =>
      ["All", "Expenses", "Income"].filter(
        (name) => types.getByRole("button", { name }).getAttribute("aria-pressed") === "true"
      );

    expect(pressed()).toEqual(["All"]);
    await user.click(types.getByRole("button", { name: "Expenses" }));
    expect(pressed()).toEqual(["Expenses"]);
  });

  it("removes a transfer row and says so", async () => {
    mockAccounts = [
      { id: "a1", name: "Trust", color: "#c26b6b", archived: false },
      { id: "a2", name: "DBS", color: "#7cb37c", archived: false },
    ];
    mockTransfers = [
      { _id: "m1", date: "2026-08-06T00:00:00.000Z", from: "a2", to: "a1", amount: 50 },
    ];
    const closeWindow = holdUndoWindow();
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Delete transfer of $50.00" }));

    await waitFor(() => expect(screen.queryByText("$50.00")).not.toBeInTheDocument());
    expect(showToast.mock.calls.at(-1)[0]).toMatchObject({
      message: "Transfer removed",
      variant: "info",
      duration: 10000,
      action: { label: "Undo" },
    });
    expect(removeTransfer).not.toHaveBeenCalled();
    closeWindow();
    expect(removeTransfer).toHaveBeenCalledWith("m1");
  });
});

describe("the account activity row", () => {
  const lunch = {
    _id: "t1",
    date: "2026-08-05T00:00:00.000Z",
    type: "expense",
    amount: 12,
    category: "F & B",
    description: "Lunch",
    accountId: "a1",
  };
  const totals = {
    period: { start: "2026-08-01", end: "2026-08-31", savings: 0, funding: null },
    accounts: [
      { id: "a1", name: "Trust", color: "#c26b6b", archived: false, income: 0, spent: 12 },
      { id: "a2", name: "DBS", color: "#7cb37c", archived: false, income: 800, spent: 0 },
    ],
    totals: { income: 800, spent: 12, net: 788, reserved: 0, leftToSpend: 788 },
  };

  it("sits between the type pills and the list", async () => {
    mockAccounts = totals.accounts;
    mockTotals = totals;
    mockTransactions = [lunch];
    renderPage();
    const row = await screen.findByRole("button", { name: /2 accounts ·/ });
    const types = screen.getByRole("group", { name: "Filter by type" });
    const entry = await screen.findByText("Lunch");
    const follows = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;

    expect(follows(types, row)).toBeTruthy();
    expect(follows(row, entry)).toBeTruthy();
  });

  it("is absent with no accounts", async () => {
    mockTotals = totals;
    mockTransactions = [lunch];
    renderPage();
    await screen.findByText("Lunch");

    expect(screen.queryByRole("button", { name: /accounts? ·/ })).not.toBeInTheDocument();
  });

  it("opens Move Money from the sheet's Transfer", async () => {
    mockAccounts = totals.accounts;
    mockTotals = totals;
    mockTransactions = [lunch];
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: /2 accounts ·/ }));
    await user.click(screen.getByRole("button", { name: "Transfer" }));

    expect(await screen.findByRole("dialog", { name: "Move Money" })).toBeInTheDocument();
  });
});
