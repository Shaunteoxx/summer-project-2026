// Repeating entries: the rules that write transactions on their own.
//
// The thing worth guarding here is that the sheet describes what the rule will
// actually do. A rule can't reach into the past and a monthly one shifts in
// short months, and both are invisible until an entry appears — or doesn't.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
// jsdom drops a font-size it can't parse (cqw), so the amount's sizing is
// pinned through what is asked of fitCss and what it hands back.
const fitCss = vi.fn(() => "13px");
vi.mock("@/lib/fit", async (importOriginal) => ({
  ...(await importOriginal()),
  fitCss: (...args) => fitCss(...args),
}));

let mockAccounts = [];
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    active: mockAccounts.filter((a) => !a.archived),
    hasAccounts: mockAccounts.filter((a) => !a.archived).length > 0,
    getAccount: (id) => mockAccounts.find((a) => a.id === id),
  }),
}));

vi.mock("@/hooks/useCategories", async () => {
  const { Tag } = await import("lucide-react");
  const cat = (name, type) => ({ name, type, color: "#888", icon: Tag });
  return {
    useCategories: () => ({
      categoriesByType: {
        expense: [cat("Shopping", "expense"), cat("Transport", "expense")],
        income: [cat("Allowance", "income")],
      },
      getCategory: (name) => cat(name, "expense"),
      addCategory: vi.fn(),
    }),
  };
});

import RecurringSheet, { describeSchedule } from "@/components/RecurringSheet";

const rent = {
  id: "r1",
  description: "Rent",
  amount: 800,
  type: "expense",
  category: "Shopping",
  accountId: null,
  frequency: "monthly",
  dayOfMonth: 1,
  weekday: null,
  startKey: "2026-08-11",
  lastRunKey: "2026-08-11",
  paused: false,
};

const onAdd = vi.fn();
const onUpdate = vi.fn();
const onRemove = vi.fn();

const show = (rules = []) =>
  render(
    <RecurringSheet
      open
      onClose={vi.fn()}
      rules={rules}
      onAdd={onAdd}
      onUpdate={onUpdate}
      onRemove={onRemove}
    />
  );

/** Open the "new entry" form and hand back the dialog scope. */
const startNew = async (user, rules = []) => {
  show(rules);
  await user.click(screen.getByRole("button", { name: /New Repeating Entry/ }));
  return within(screen.getByRole("dialog"));
};

/** Type an amount on the keypad the amount opens, as the transaction form does. */
const enterAmount = async (user, sheet, keys) => {
  await user.click(sheet.getByRole("button", { name: /^Amount,/ }));
  for (const key of String(keys)) {
    await user.click(screen.getByRole("button", { name: key === "." ? "Decimal point" : key }));
  }
  await user.click(screen.getByRole("button", { name: /^Use/ }));
};

/** Open the day field and pick one, by its spoken name ("1st", "Tuesday"). */
const chooseDay = async (user, sheet, name) => {
  await user.click(sheet.getByRole("button", { name: /Choose day$/ }));
  await user.click(sheet.getByRole("button", { name }));
};

beforeEach(() => {
  mockAccounts = [];
  onAdd.mockReset().mockResolvedValue({});
  onUpdate.mockReset().mockResolvedValue({});
  onRemove.mockReset().mockResolvedValue({});
});

describe("describing a schedule", () => {
  it("reads as a sentence rather than a data dump", () => {
    expect(describeSchedule(rent)).toBe("Monthly on the 1st");
    expect(describeSchedule({ ...rent, dayOfMonth: 2 })).toBe("Monthly on the 2nd");
    expect(describeSchedule({ ...rent, dayOfMonth: 3 })).toBe("Monthly on the 3rd");
    expect(describeSchedule({ ...rent, dayOfMonth: 11 })).toBe("Monthly on the 11th");
    expect(describeSchedule({ ...rent, dayOfMonth: 22 })).toBe("Monthly on the 22nd");
    expect(describeSchedule({ frequency: "weekly", weekday: 2 })).toBe(
      "Weekly on Tuesday"
    );
  });
});

describe("adding a rule", () => {
  it("is laid out like the transaction form", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    // Amount as the hero, opening the keypad; categories as the icon grid;
    // description by its placeholder, not a label above it.
    expect(sheet.getByRole("button", { name: "Amount, not set. Opens calculator." })).toBeInTheDocument();
    expect(sheet.getByRole("group", { name: "Entry type" })).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: "Shopping" })).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: "New" })).toBeInTheDocument();
    expect(sheet.getByLabelText("Description")).toHaveAttribute("placeholder", "e.g. Rent");
    // One submit button, as there; the sheet's close button is the way back.
    expect(sheet.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("titles its keypad Amount", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    await user.click(sheet.getByRole("button", { name: /^Amount,/ }));

    expect(screen.getByRole("heading", { name: "Amount" })).toBeInTheDocument();
  });

  it("sends the schedule the form describes", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    await user.click(sheet.getByRole("button", { name: "Shopping" }));
    await enterAmount(user, within(screen.getByRole("dialog")), "800");
    const form = within(screen.getByRole("dialog"));
    await chooseDay(user, form, "1st");
    expect(form.getByRole("button", { name: /On the 1st of each month/ })).toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Add Repeating Entry" }));

    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Shopping",
        amount: 800,
        type: "expense",
        category: "Shopping",
        frequency: "monthly",
        dayOfMonth: 1,
      })
    );
    // A monthly rule carries no weekday to be misread later.
    expect(onAdd.mock.calls[0][0]).not.toHaveProperty("weekday");
  });

  it("swaps the day picker when the rule goes weekly", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    await user.click(sheet.getByRole("button", { name: "Weekly" }));
    await user.click(sheet.getByRole("button", { name: /Choose day$/ }));
    expect(sheet.queryByRole("group", { name: "Day of the month" })).not.toBeInTheDocument();
    await user.click(
      within(sheet.getByRole("group", { name: "Day of the week" })).getByRole("button", {
        name: "Tuesday",
      })
    );
    expect(sheet.getByRole("button", { name: /Every Tuesday/ })).toBeInTheDocument();

    await user.click(sheet.getByRole("button", { name: "Shopping" }));
    await enterAmount(user, sheet, "15");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Add Repeating Entry" })
    );

    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ frequency: "weekly", weekday: 2 })
    );
    expect(onAdd.mock.calls[0][0]).not.toHaveProperty("dayOfMonth");
  });

  it("warns that a late day shifts in short months, before it happens", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    await chooseDay(user, sheet, "28th");
    expect(sheet.queryByText(/Shorter months/)).not.toBeInTheDocument();
    await chooseDay(user, sheet, "31st");

    expect(sheet.getByText("Shorter months use their last day.")).toBeInTheDocument();
  });

  it("won't offer a start date in the past", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    // The server refuses one anyway; the date field shouldn't let it be
    // picked in the first place.
    const today = new Date();
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    expect(sheet.getByLabelText("Starting from")).toHaveAttribute("min", ymd);
  });

  it("refuses to save without a category or an amount", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    await user.click(sheet.getByRole("button", { name: "Add Repeating Entry" }));

    expect(sheet.getByText("Choose a category.")).toBeInTheDocument();
    expect(sheet.getByText("Enter an amount greater than $0.")).toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("offers income categories once the entry is income", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);

    await user.click(sheet.getByRole("button", { name: "Income" }));

    expect(sheet.getByRole("button", { name: "Allowance" })).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Shopping" })).not.toBeInTheDocument();
  });

  it("tags an account through the same field the transaction form uses", async () => {
    mockAccounts = [
      { id: "a1", name: "DBS", color: "#7cb37c", archived: false },
      { id: "a2", name: "Trust", color: "#c26b6b", archived: false },
    ];
    const user = userEvent.setup();
    const sheet = await startNew(user);

    await user.click(sheet.getByRole("button", { name: /^Paid from: no account/ }));
    await user.click(sheet.getByRole("button", { name: "Trust" }));
    expect(sheet.getByRole("button", { name: /^Paid from: Trust/ })).toBeInTheDocument();

    await user.click(sheet.getByRole("button", { name: "Shopping" }));
    await enterAmount(user, sheet, "20");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Add Repeating Entry" })
    );
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ accountId: "a2" }));
  });
});

describe("managing rules", () => {
  it("says what a rule will do without opening it", async () => {
    show([rent]);

    expect(screen.getByText(/Monthly on the 1st/)).toBeInTheDocument();
    expect(screen.getByText("−$800.00")).toBeInTheDocument();
  });

  it("leaves the start date alone when editing an existing rule", async () => {
    const user = userEvent.setup();
    show([rent]);

    await user.click(screen.getByRole("button", { name: "Edit Rent" }));
    const sheet = within(screen.getByRole("dialog"));

    // Moving a running rule's start backwards would be a back-fill by another
    // name, so it simply isn't offered.
    expect(sheet.queryByLabelText("Starting from")).not.toBeInTheDocument();
    expect(
      sheet.getByRole("button", { name: "Amount, 800.00 dollars. Opens calculator." })
    ).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: /On the 1st of each month/ })).toBeInTheDocument();

    await enterAmount(user, sheet, "950");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Save Changes" })
    );

    expect(onUpdate).toHaveBeenCalledWith("r1", expect.objectContaining({ amount: 950 }));
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty("startKey");
  });

  it("pauses and resumes from the list", async () => {
    const user = userEvent.setup();
    show([rent]);

    await user.click(screen.getByRole("button", { name: "Pause Rent" }));
    expect(onUpdate).toHaveBeenCalledWith("r1", { paused: true });

    show([{ ...rent, paused: true }]);
    await user.click(screen.getAllByRole("button", { name: "Resume Rent" })[0]);
    expect(onUpdate).toHaveBeenLastCalledWith("r1", { paused: false });
  });

  it("asks before removing one", async () => {
    const user = userEvent.setup();
    show([rent]);

    await user.click(screen.getByRole("button", { name: "Remove Rent" }));
    expect(onRemove).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Yes, remove Rent" }));
    expect(onRemove).toHaveBeenCalledWith("r1");
  });

  it("lets you back out of a removal, and puts pause back", async () => {
    const user = userEvent.setup();
    show([rent]);

    await user.click(screen.getByRole("button", { name: "Remove Rent" }));
    // One decision at a time: pause steps aside while removal is armed.
    expect(screen.queryByRole("button", { name: "Pause Rent" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Keep Rent" }));
    expect(onRemove).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Pause Rent" })).toBeInTheDocument();
  });

  it("says the history survives, since the accounts list refuses for the opposite reason", async () => {
    show([rent]);

    expect(
      screen.getByText(/entries it has already added stay in your ledger/i)
    ).toBeInTheDocument();
  });

  it("explains itself when there's nothing set up yet", async () => {
    show([]);

    // ADR 0041's wording, and nothing after it: the line has two lines to fit in.
    expect(screen.getByText(/^Rent,/)).toHaveTextContent(
      /^Rent, subscriptions, an allowance: anything that lands monthly\.$/
    );
  });
});

describe("a rule's row with a huge amount (ADR 0035, ticket 86)", () => {
  it("keeps the description a readable width and steps the amount down before it takes a line", () => {
    show([{ ...rent, description: "Quarterly premium for the whole family", amount: 1000000000 }]);

    const amount = screen.getByText("−$1,000,000,000.00");
    expect(amount).toHaveStyle({ fontSize: "13px" });
    expect(fitCss).toHaveBeenCalledWith("−$1,000,000,000.00", { max: 14, reserve: 144 });
    // The amount is measured against the line it shares with the description.
    expect(amount.parentElement.getAttribute("style")).toMatch(/container-type:\s*inline-size/);
    // 8.5rem is about as narrow as a description reads; below it the amount
    // drops to its own line instead.
    const description = screen.getByText("Quarterly premium for the whole family");
    expect(description.className).toMatch(/min-w-\[8\.5rem\]/);
    expect(description.className).toMatch(/line-clamp-2/);
  });
});

describe("focus across the sheet's inner views", () => {
  const settle = () => act(async () => { await new Promise((r) => requestAnimationFrame(r)); });

  it("lands inside the new-entry form, and returns to the opener on the list", async () => {
    const user = userEvent.setup();
    show([rent]);
    await settle();
    await user.click(screen.getByRole("button", { name: /New Repeating Entry/ }));
    await settle();
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);

    await user.click(screen.getByRole("button", { name: "Back to the list" }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /New Repeating Entry/ }));
  });

  it("keeps focus inside the sheet through the amount keypad and back to the amount", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);
    await settle();
    await user.click(sheet.getByRole("button", { name: /^Amount,/ }));
    await settle();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    await user.click(screen.getByRole("button", { name: "Back to form" }));
    await settle();
    expect(document.activeElement).toBe(document.getElementById("rule-amount"));
  });

  it("returns to the right row when two entries share a description", async () => {
    const user = userEvent.setup();
    show([rent, { ...rent, id: "r2", amount: 900 }]);
    await settle();
    await user.click(screen.getAllByRole("button", { name: "Edit Rent" })[1]);
    await settle();
    await user.click(screen.getByRole("button", { name: "Back to the list" }));
    await settle();
    expect(document.activeElement).toBe(screen.getAllByRole("button", { name: "Edit Rent" })[1]);
  });

  it("returns to the row that opened an edit", async () => {
    const user = userEvent.setup();
    show([rent]);
    await settle();
    await user.click(screen.getByRole("button", { name: "Edit Rent" }));
    await settle();
    expect(document.activeElement).not.toBe(document.body);
    await user.click(screen.getByRole("button", { name: "Back to the list" }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit Rent" }));
  });
});

describe("the How often control", () => {
  it("uses the shared sliding pill, 44px segments, and keeps aria-pressed", async () => {
    const user = userEvent.setup();
    const sheet = await startNew(user);
    const group = sheet.getByRole("group", { name: "How often" });
    const pill = () => group.querySelector(':scope > span[aria-hidden="true"]');
    expect(pill()).not.toBeNull();
    expect(pill().style.transform).toBe("none");

    const weekly = sheet.getByRole("button", { name: "Weekly" });
    expect(weekly).toHaveAttribute("aria-pressed", "false");
    expect(weekly).toHaveClass("min-h-11");
    await user.click(weekly);
    expect(weekly).toHaveAttribute("aria-pressed", "true");
    expect(pill().style.transform).toMatch(/translateX/);
  });
});

describe("a rule's details line with long names (ADR 0035, ticket 103)", () => {
  const category = "Quarterly Insurance Premiums And Excess1";
  const long = { ...rent, category, accountId: "a1" };
  const meta = () => document.getElementById("rule-r1-meta");

  beforeEach(() => {
    mockAccounts = [{ id: "a1", name: "Bartholomew Joint Saving" }];
  });

  const clamped = () => meta().querySelector(".line-clamp-2");
  const names = `Monthly on the 1st · ${category} · Bartholomew Joint Saving`;

  it("stops at two lines, with the repeat day first so it is never what gets cut", () => {
    show([long]);

    expect(clamped().textContent).toBe(names);
    expect(clamped()).toHaveClass("break-words");
    // `block` would override line-clamp's own display and the clamp would do nothing.
    expect(clamped()).not.toHaveClass("block");
  });

  it("keeps the Paused tag outside what the clamp can cut", () => {
    show([{ ...long, paused: true }]);

    expect(clamped().textContent).toBe(names);
    expect(clamped()).not.toContainElement(screen.getByText("Paused"));
    expect(meta().textContent).toBe(`${names} · Paused`);
  });
});
