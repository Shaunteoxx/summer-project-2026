// Account activity, on the Transactions page. Two things are worth pinning.
//
// First, In and Out are derived rather than served: the API reports income,
// spent and the two transfer directions separately, and the card folds them
// into two columns. Get that wrong and money silently vanishes from the card.
//
// Second, it still reconciles. Total In − Total Out − the savings reserve is
// the same "left to spend" the budget is built from — transfers cancel across
// accounts, so including them in the columns doesn't break the arithmetic.
//
// Third, the sentence under the Total is term mode's alone. Its job is to
// explain a "Total In $0.00" sitting above a month that still has money, which
// only happens when the money was banked in an earlier cycle. Everywhere else
// the columns need no explaining and Home already carries all three figures.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-08-07",
}));

const fetchAccountTotals = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchAccountTotals: (...a) => fetchAccountTotals(...a),
}));

let mockHasAccounts = true;
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({ hasAccounts: mockHasAccounts }),
}));

import AccountsCard from "@/components/AccountsCard";

const account = (over = {}) => ({
  id: "a1",
  name: "Trust",
  color: "#CC624E",
  archived: false,
  income: 0,
  spent: 0,
  transfersIn: 0,
  transfersOut: 0,
  ...over,
});

const payload = (over = {}) => ({
  period: { start: "2026-08-01", end: "2026-08-31", savings: 200, funding: null },
  accounts: [
    account({ id: "a1", name: "Trust", spent: 448 }),
    account({ id: "a2", name: "DBS", color: "#1290CC", income: 800 }),
  ],
  totals: { income: 800, spent: 448, net: 352, reserved: 200, leftToSpend: 152 },
  ...over,
});

/** The [in, out] cells of the row whose label matches. */
const cellsFor = (label) => {
  const row = screen.getByText(label).closest("li, div");
  // The two figures sit in one wrapper, so they wrap under the name together.
  const kids = [...row.lastElementChild.children];
  return kids.slice(-2).map((n) => n.textContent);
};

const ROW = /accounts? ·/;
const findRow = () => screen.findByRole("button", { name: ROW });
/** The collapsed row, then the card in the sheet it opens. */
const openCard = async (card = <AccountsCard />) => {
  const view = render(card);
  fireEvent.click(await findRow());
  await screen.findByRole("dialog");
  return view;
};

beforeEach(() => {
  mockHasAccounts = true;
  fetchAccountTotals.mockReset().mockResolvedValue(payload());
});

// The term-mode funding sentence (ADR 0036), as one string.
const sentence = () => {
  const p = [...document.querySelectorAll("p")].find((el) =>
    /reserved/.test(el.textContent)
  );
  return p ? p.textContent.replace(/\s+/g, " ").trim() : null;
};

describe("account activity", () => {
  it("splits each account into what came in and what went out", async () => {
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(cellsFor("Trust")).toEqual(["—", "$448.00"]);
    expect(cellsFor("DBS")).toEqual(["$800.00", "—"]);
  });

  it("shows an em-dash, not $0.00, where a direction is unused", async () => {
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    // A column of zeroes reads as data; a column of dashes reads as
    // "not applicable", which is what it is.
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  });

  it("folds transfers into the columns they moved through", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 448, transfersIn: 400 }),
          account({ id: "a2", name: "DBS", income: 800, transfersOut: 400 }),
        ],
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(cellsFor("Trust")).toEqual(["$400.00", "$448.00"]);
    expect(cellsFor("DBS")).toEqual(["$800.00", "$400.00"]);
    // Transfers cancel, so the totals are unmoved by them.
    expect(cellsFor("Total")).toEqual(["$1,200.00", "$848.00"]);
  });

  it("puts money paid back on a shared bill In where it landed", async () => {
    // A $12.80 dinner on Trust PayWave, $5.90 PayNowed back into DBS. The
    // columns show what the banks show; the budget counts $6.90.
    fetchAccountTotals.mockResolvedValue(
      payload({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 12.8 }),
          account({ id: "a2", name: "DBS", income: 800, paidBackIn: 5.9 }),
        ],
        totals: { income: 800, spent: 6.9, net: 793.1, reserved: 200, leftToSpend: 593.1 },
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(cellsFor("Trust")).toEqual(["—", "$12.80"]);
    expect(cellsFor("DBS")).toEqual(["$805.90", "—"]);
    expect(cellsFor("Total")).toEqual(["$805.90", "$12.80"]);
  });

  it("totals what is on screen", async () => {
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    expect(cellsFor("Total")).toEqual(["$800.00", "$448.00"]);
  });

  it("leaves the budget to Home when nothing needs reconciling", async () => {
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    // Total In is the income and Total Out the spending, so the columns speak
    // for themselves. The sentence that used to sit here restated the reserve
    // and left-to-spend, both of which Home already shows.
    expect(screen.queryByText(/for savings/)).not.toBeInTheDocument();
    expect(screen.queryByText(/left to spend/)).not.toBeInTheDocument();
    expect(screen.queryByText("$152.00")).not.toBeInTheDocument();
  });

  it("keeps untagged rows visible so the arithmetic still ties out", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({ unassigned: { income: 0, spent: 12, net: -12 } })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Not Assigned")).toBeInTheDocument());

    expect(cellsFor("Not Assigned")).toEqual(["—", "$12.00"]);
    expect(cellsFor("Total")).toEqual(["$800.00", "$460.00"]);
  });

  it("drops an archived account once nothing moved through it", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 448 }),
          account({ id: "a2", name: "Old card", archived: true }),
        ],
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(screen.queryByText("Old card")).not.toBeInTheDocument();
  });

  it("keeps an archived account that still has movement in the period", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 448 }),
          account({ id: "a2", name: "Old card", archived: true, spent: 30 }),
        ],
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Old card")).toBeInTheDocument());
  });

  it("offers a transfer only when there is somewhere to transfer to", async () => {
    // The page decides: it passes a handler only with two or more accounts,
    // since moving money to yourself isn't a thing.
    const { unmount } = await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Transfer" })).not.toBeInTheDocument();
    unmount();

    await openCard(<AccountsCard onTransfer={() => {}} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Transfer" })).toBeInTheDocument()
    );
  });

  it("renders nothing at all until the user has made an account", async () => {
    mockHasAccounts = false;
    const { container } = render(<AccountsCard />);

    expect(container).toBeEmptyDOMElement();
    expect(fetchAccountTotals).not.toHaveBeenCalled();
  });

  it("stays out of the way between periods in days mode", async () => {
    fetchAccountTotals.mockResolvedValue({ period: null, accounts: [], totals: {} });
    const { container } = render(<AccountsCard />);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("costs itself, not the page, when the request fails", async () => {
    fetchAccountTotals.mockRejectedValue(new Error("nope"));
    const { container } = render(<AccountsCard />);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

// Term mode: the cycle's money is a slice of a lump sum spread over several
// months. It must not become a row — in the month the money actually lands it
// is already sitting in an account, and a row would total it twice.
describe("a funded term cycle", () => {
  const funded = (over = {}) => ({
    period: {
      start: "2026-08-01", end: "2026-08-31", savings: 200, funding: 1000,
      fundedBy: ["Allowance"],
    },
    accounts: [
      account({ id: "a1", name: "Trust", spent: 448 }),
      account({ id: "a2", name: "DBS", color: "#1290CC" }),
    ],
    totals: { income: 0, spent: 448, funding: 1000, net: -448, reserved: 200, leftToSpend: 352 },
    ...over,
  });

  it("says where the money came from", async () => {
    fetchAccountTotals.mockResolvedValue(funded());
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(screen.getByText("$1,000.00")).toBeInTheDocument();
    expect(sentence()).toBe("$1,000.00 from Allowance − $200.00 reserved − $448.00 spent = $352.00 left.");
  });

  it("names two sources, and counts the rest past that", async () => {
    const withSources = (fundedBy) =>
      funded({ period: { ...funded().period, fundedBy } });

    fetchAccountTotals.mockResolvedValue(withSources(["Allowance", "Gifts"]));
    const { unmount } = await openCard();
    await screen.findByText("Trust");
    expect(sentence()).toMatch(/^\$1,000\.00 from Allowance and Gifts − /);
    unmount();

    // A third name would push the sentence onto a third line at phone width.
    fetchAccountTotals.mockResolvedValue(withSources(["Allowance", "Gifts", "Job"]));
    await openCard();
    await screen.findByText("Trust");
    expect(sentence()).toMatch(/^\$1,000\.00 from Allowance and 2 others − /);
  });

  it("leaves the source off when nothing came in", async () => {
    fetchAccountTotals.mockResolvedValue(
      funded({ period: { ...funded().period, funding: 0, fundedBy: [] } })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(sentence()).toBe("$0.00 − $200.00 reserved − $448.00 spent = $352.00 left.");
  });

  it("states the whole subtraction, not two thirds of it", async () => {
    fetchAccountTotals.mockResolvedValue(funded());
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    // It used to narrate $1,000 minus $200 and then announce $352, leaving the
    // reader to find the missing $448 in the Out column above.
    expect(sentence()).toContain("− $200.00 reserved − $448.00 spent = $352.00 left.");
  });

  it("says how far over budget you are when the cycle is overspent", async () => {
    fetchAccountTotals.mockResolvedValue(
      funded({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 900 }),
          account({ id: "a2", name: "DBS", color: "#1290CC" }),
        ],
        totals: {
          income: 0,
          spent: 900,
          funding: 1000,
          net: -900,
          reserved: 200,
          leftToSpend: -100,
        },
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(sentence()).toBe("$1,000.00 from Allowance − $200.00 reserved − $900.00 spent = $100.00 over.");
  });

  it("counts spending, not the Out column, when transfers moved money", async () => {
    // Out includes transfers between the user's own accounts. They cancel and
    // never touched the budget, so quoting the Out total here would announce a
    // subtraction that doesn't reach leftToSpend.
    fetchAccountTotals.mockResolvedValue(
      funded({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 448, transfersOut: 300 }),
          account({ id: "a2", name: "DBS", color: "#1290CC", transfersIn: 300 }),
        ],
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(cellsFor("Total")).toEqual(["$300.00", "$748.00"]);
    expect(sentence()).toContain("− $448.00 spent = ");
  });

  it("keeps the Total equal to the account rows, not the allowance", async () => {
    fetchAccountTotals.mockResolvedValue(funded());
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    // Nothing came in through an account this month, so Total In is nil — the
    // allowance is explained underneath rather than counted as activity.
    expect(cellsFor("Total")).toEqual(["$0.00", "$448.00"]);
  });

  it("does not double-count the lump sum in the month it arrives", async () => {
    // Cycle one: the $6,000 really is in DBS, and $1,000 of it is this month's.
    fetchAccountTotals.mockResolvedValue(
      funded({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 448 }),
          account({ id: "a2", name: "DBS", color: "#1290CC", income: 6000 }),
        ],
        totals: {
          income: 6000, spent: 448, funding: 1000,
          net: 5552, reserved: 200, leftToSpend: 352,
        },
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    // $6,000, not $7,000.
    expect(cellsFor("Total")).toEqual(["$6,000.00", "$448.00"]);
  });

  it("reads the same in the month the money arrives", async () => {
    // Cycle one: the lump sum is in the In column above. The sentence used to
    // need a second version for this month; naming the source works for both.
    fetchAccountTotals.mockResolvedValue(
      funded({
        accounts: [
          account({ id: "a1", name: "Trust", spent: 448 }),
          account({ id: "a2", name: "DBS", color: "#1290CC", income: 6000 }),
        ],
        totals: {
          income: 6000, spent: 448, funding: 1000,
          net: 5552, reserved: 200, leftToSpend: 352,
        },
      })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(sentence()).toBe("$1,000.00 from Allowance − $200.00 reserved − $448.00 spent = $352.00 left.");
  });

  it("adds no sentence outside term mode", async () => {
    fetchAccountTotals.mockResolvedValue(payload());
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());

    expect(sentence()).toBeNull();
  });
});

// The card is a set of sums over one window and used to name none of them.
describe("naming the window", () => {
  it("says which window the sums cover", async () => {
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());
    expect(screen.getByText("August 2026")).toBeInTheDocument();
  });

  it("names a part-month window by its dates", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({ period: { start: "2026-08-15", end: "2026-08-31", savings: 0, funding: null } })
    );
    await openCard();
    await waitFor(() => expect(screen.getByText("Trust")).toBeInTheDocument());
    expect(screen.getByText("15 – 31 Aug")).toBeInTheDocument();
  });
});

// Ticket 60. jsdom can't measure, so this pins what the card asks the browser
// for; the fit itself is checked in a real one.
describe("figures too wide for their column", () => {
  const huge = () =>
    payload({
      accounts: [
        account({ id: "a1", name: "Trust", spent: 658.88, transfersOut: 1e9 }),
        account({ id: "a2", name: "DBS", transfersIn: 1e9 }),
      ],
    });
  const figure = (text) => screen.getAllByText(text)[0];

  it("sizes each figure to its column by its own length", async () => {
    fetchAccountTotals.mockResolvedValue(huge());
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    // $1,000,000,658.88: 17 characters, three commas and a point counting half.
    expect(figure("$1,000,000,658.88").style.getPropertyValue("--figure-chars")).toBe("15");
    // The same on the Total line.
    for (const el of screen.getAllByText("$1,000,000,000.00")) {
      expect(el.style.getPropertyValue("--figure-chars")).toBe("15");
    }
  });

  it("gives each column one width, wide enough for its longest figure", async () => {
    fetchAccountTotals.mockResolvedValue(huge());
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    const card = screen.getByTestId("account-columns");
    // 15 characters of 0.875rem type, 0.62em each.
    expect(card.style.getPropertyValue("--in-width")).toContain("8.1375rem");
    expect(card.style.getPropertyValue("--out-width")).toContain("8.1375rem");
  });

  // ADR 0035: an amount steps down to 12px and no further; past that the row
  // gives it room (the name drops to its own line) instead.
  it("never sizes a figure under 12px, and reserves the room for that", async () => {
    fetchAccountTotals.mockResolvedValue(huge());
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    expect(figure("$1,000,000,658.88").style.fontSize).toMatch(/^clamp\(0\.75rem,/);
    const card = screen.getByTestId("account-columns");
    // 15 characters of 0.75rem (12px) type, 0.66em each (room for a semibold total), plus 0.5rem between columns.
    expect(card.style.getPropertyValue("--in-floor")).toBe("7.925rem");
    expect(card.style.getPropertyValue("--out-floor")).toBe("7.925rem");
  });

  // At a larger text size the figures grow and the pixel widths above don't, so
  // In and Out printed over each other. The columns also get a width in em of
  // the figure's own size, which is the same floor at the normal size.
  it("widens each column with the text, and lets Out drop under In when the pair won't fit", async () => {
    fetchAccountTotals.mockResolvedValue(huge());
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    const card = screen.getByTestId("account-columns");
    // 15 digits of 12/14 em at 0.66em each, plus the 0.5rem gap as 0.5714em.
    expect(card.style.getPropertyValue("--in-grown")).toBe("calc(15 * 0.5657em + 0.5714em)");
    const cell = figure("$1,000,000,658.88").parentElement;
    expect(cell.className).toContain("var(--out-grown)");
    // The pair of columns wraps, right-aligned, rather than overflowing the row.
    expect(cell.parentElement).toHaveClass("flex-wrap");
    expect(cell.parentElement).toHaveClass("max-w-full");
    // The header's In and Out follow the same widths, in the same size of type.
    const inHead = screen.getByText("In").parentElement;
    expect(inHead.className).toContain("var(--in-grown)");
    expect(inHead.parentElement).toHaveClass("flex-wrap");
  });

  it("lets an account name wrap to two lines instead of cutting it to one", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({
        accounts: [account({ id: "a1", name: "Bartholomew Joint Saving", spent: 5 })],
      })
    );
    await openCard();
    const name = await screen.findByText("Bartholomew Joint Saving");
    expect(name).toHaveClass("line-clamp-2");
    expect(name).not.toHaveClass("truncate");
  });

  it("keeps the type in rem, so it still follows the reader's text size", async () => {
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    expect(screen.getAllByText("$800.00")[0].style.fontSize).toContain("0.875rem");
  });

  it("leaves the columns as they were for ordinary figures", async () => {
    await openCard();
    await waitFor(() => expect(screen.getByText("Total")).toBeInTheDocument());

    const card = screen.getByTestId("account-columns");
    expect(card.style.getPropertyValue("--in-width")).toMatch(/^clamp\(84px,/);
    expect(card.style.getPropertyValue("--out-width")).toMatch(/^clamp\(80px,/);
  });
});

describe("the collapsed row", () => {
  it("says how many accounts, what came in and what went out", async () => {
    render(<AccountsCard />);

    expect(await findRow()).toHaveTextContent("2 accounts · +$800.00 · −$448.00");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Trust")).not.toBeInTheDocument();
  });

  it("says 1 account for one", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({ accounts: [account({ spent: 448 })] })
    );
    render(<AccountsCard />);

    expect(await findRow()).toHaveTextContent("1 account · $0.00 · −$448.00");
  });

  it("keeps a huge total whole", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({ accounts: [account({ income: 1234567.89 })] })
    );
    render(<AccountsCard />);

    expect(await findRow()).toHaveTextContent("1 account · +$1,234,567.89 · $0.00");
  });

  it("never counts term funding as money in", async () => {
    fetchAccountTotals.mockResolvedValue(
      payload({
        period: {
          start: "2026-08-01", end: "2026-08-31", savings: 200, funding: 1000,
          fundedBy: ["Allowance"],
        },
        accounts: [account({ spent: 448 })],
      })
    );
    render(<AccountsCard />);

    expect(await findRow()).toHaveTextContent("1 account · $0.00 · −$448.00");
    expect(screen.queryByText(/1,000/)).not.toBeInTheDocument();
  });

  it("holds its place while the totals load", async () => {
    fetchAccountTotals.mockReturnValue(new Promise(() => {}));
    render(<AccountsCard />);

    expect(screen.getByTestId("account-row-loading")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("opens the full card, with Transfer", async () => {
    await openCard(<AccountsCard onTransfer={() => {}} />);

    expect(screen.getByRole("dialog", { name: "Account Activity" })).toBeInTheDocument();
    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Transfer" })).toBeInTheDocument();
  });

  it("closes the sheet before handing over to the transfer", async () => {
    const onTransfer = vi.fn();
    await openCard(<AccountsCard onTransfer={onTransfer} />);
    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));

    expect(onTransfer).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

// ADR 0041: stacked, In and Out would be told apart by colour and order alone,
// so each figure says which it is. jsdom has no layout: "stacked" is the Out
// heading sitting lower than the In heading.
describe("In and Out stacked", () => {
  const stack = () =>
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get() {
        return this.textContent === "Out" ? 20 : 0;
      },
    });
  afterEach(() => delete HTMLElement.prototype.offsetTop);

  it("labels every figure, the Total's and the dashes included", async () => {
    stack();
    await openCard();

    expect(cellsFor("Trust")).toEqual(["In —", "Out $448.00"]);
    expect(cellsFor("DBS")).toEqual(["In $800.00", "Out —"]);
    expect(cellsFor("Total")).toEqual(["In $800.00", "Out $448.00"]);
  });

  // One string per figure, so VoiceOver reads the label with its amount; the
  // line may break only between the two, never inside the amount.
  it("keeps label and amount in one text, free to break between them", async () => {
    stack();
    await openCard();

    const figure = screen.getAllByText("Out $448.00")[0];
    expect(figure.childNodes).toHaveLength(1);
    expect(figure).not.toHaveClass("whitespace-nowrap");
    expect(figure.parentElement).toHaveClass("w-full");
    // Sized by the amount alone: "$448.00" is 6.5 figures, the label adds none.
    expect(figure.style.getPropertyValue("--figure-chars")).toBe("6.5");
  });

  it("adds no label while the columns sit side by side", async () => {
    await openCard();

    expect(cellsFor("Trust")).toEqual(["—", "$448.00"]);
    expect(screen.getAllByText("$448.00")[0]).toHaveClass("whitespace-nowrap");
  });
});
