// Black-box tests for the guided tours and the setup checklist. Expectations
// come from the README (Guided tours and tips, Homepage), ADR 0002 (a new user
// is new for life, not per period), GLOSSARY.md and ticket 08. The fake account
// keeps what the app saves to it, so "reload on another device" is a remount
// with localStorage cleared.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, cleanup, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer, entry } from "./_fakeServer.js";
import { renderAt, setDeviceDate, pageText, settle as appSettles } from "./_app.jsx";
import { fakeLayout } from "./_layout.js";

vi.setConfig({ testTimeout: 20000 });

let restoreLayout;
beforeEach(() => { restoreLayout = fakeLayout(); });
afterEach(() => { restoreLayout(); vi.useRealTimers(); });

// Quiet for this long is long enough for a tour that is going to start to have
// started (it waits 650ms after the page has its content).
const settle = (quiet = 900) => appSettles(quiet);
const never = () => new Promise(() => {});
const broken = async () => { throw Object.assign(new Error("Request failed"), { response: { status: 500, data: {} } }); };

const MARCH = "2026-03-10";
const window31 = { start: "2026-03-01", end: "2026-03-31", days: 31, savings: 0, savesTotal: 3, daysLeft: 22, funding: null, cycle: null, cycles: null };
const termRow = { id: "t1", start: "2026-03-01", end: "2026-08-31", months: 6, income: 600, spent: 0, saved: 0, left: 600 };
const pay = entry("a", "2026-03-01", "income", 900, "Pay");
const lunch = entry("b", "2026-03-05", "expense", 35, "Lunch");
const lastMonth = [entry("c", "2026-02-02", "income", 900, "Old pay"), entry("d", "2026-02-20", "expense", 12, "Bubble tea")];

// One account, consistent across every endpoint. `running` is whether the user
// has a window to budget; month mode always does.
function account({ mode = "month", running = mode === "month", income = false, savings = 0, spend = false, history = false, tours = [], toursOff = false, today = MARCH, displayName = "", overrides = {} } = {}) {
  const term = mode === "term" && running ? { ...termRow, income: income ? 600 : 0 } : null;
  const period = running
    ? { ...window31, savings, ...(mode === "term" ? { cycle: 1, cycles: 6, funding: income ? 150 : 0 } : {}) }
    : null;
  const ledger = [...(history ? lastMonth : []), ...(income ? [pay] : []), ...(spend ? [lunch] : [])];
  const earned = income ? 900 : 0;
  const spent = spend ? 35 : 0;
  const funding = mode === "term" ? (income ? 150 : 0) : null;
  const saved = { tours: [...tours], toursOff };
  const server = makeServer({
    today, mode, period, term, ledger,
    home: { displayName, periodIncome: earned, periodFunding: funding, periodExpenses: spent, periodSavings: savings, leftToSpend: (funding ?? earned) - spent - savings },
    streak: { hasIncome: income, periodSavings: savings, leftToSpend: (funding ?? earned) - spent - savings },
    me: { displayName, savingsByMonth: savings ? { "2026-03": savings } : {} },
    overrides,
  });
  const me = server.api.fetchMe.getMockImplementation();
  server.api.fetchMe = overrides.fetchMe ? server.api.fetchMe : vi.fn(async () => ({ ...(await me()), tours: [...saved.tours], toursOff: saved.toursOff }));
  server.api.markTours = overrides.markTours ? server.api.markTours : vi.fn(async (ids) => { saved.tours = [...new Set([...saved.tours, ...ids])]; return { tours: saved.tours }; });
  server.api.forgetTours = vi.fn(async (ids) => { saved.tours = saved.tours.filter((id) => !ids.includes(id)); return { tours: saved.tours }; });
  server.api.updateProfile = vi.fn(async (changes) => { Object.assign(saved, changes); return { ...(await server.api.fetchMe()), ...changes }; });
  return { server, saved };
}

async function open(options = {}, route = "/") {
  setDeviceDate(options.today ?? MARCH);
  const acct = account(options);
  renderAt(route, acct.server);
  await settle();
  return acct;
}
// The same account on a device that has never seen the app.
async function reload(acct, route = "/") {
  cleanup();
  localStorage.clear();
  renderAt(route, acct.server);
  await settle();
}

// A tour card is a dialog headed "N of M", or one of the setup's own.
const tourCards = () => screen.queryAllByRole("dialog").filter((d) => /^(\d+ of \d+|Getting Started)/.test(d.textContent));
const card = () => tourCards()[0] ?? null;
const press = async (name) => { fireEvent.click(within(card()).getByRole("button", { name })); await settle(300); };
async function finish() {
  for (let i = 0; i < 8 && card(); i++) {
    await press(within(card()).queryByRole("button", { name: "Done" }) ? "Done" : "Next");
  }
}
const goTo = async (tab) => {
  fireEvent.click(within(screen.getByRole("navigation")).getByRole("link", { name: tab }));
  await settle();
};

const welcome = () => tourCards().find((d) => d.textContent.includes("Welcome, shaunteo")) ?? null;

const checklist = () => /Set Up in (Three|Four) Steps/.exec(pageText())?.[1] ?? null;
const stepDone = (label) => pageText().includes(`${label} — done`);
const LABELS = {
  month: ["Log the money coming in this month", "Set what you want to keep each month", "Log your first spend"],
  days: ["Start a budget period, and say how long it runs", "Log the money coming in for it", "Set what you want to keep", "Log your first spend"],
  term: ["Set your allowance term, and say how many months it covers", "Log the lump sum once — it's split across those months for you", "Set what you want to keep each month", "Log your first spend"],
};
const doneFlags = (mode) => LABELS[mode].map((label) => {
  expect(pageText()).toContain(label);
  return stepDone(label) ? 1 : 0;
}).join("");

const RETURNING = { income: true, spend: true, savings: 100 };

describe("the welcome is for a new user only", () => {
  it.each(["month", "days", "term"])("%s mode: a new user is welcomed", async (mode) => {
    await open({ mode });
    expect(welcome()).toBeInTheDocument();
    expect(within(welcome()).getByRole("button", { name: "Let's Go" })).toBeInTheDocument();
    expect(within(welcome()).getByRole("button", { name: "Not Now" })).toBeInTheDocument();
    expect(tourCards()).toHaveLength(1);
  });

  it.each(["month", "days", "term"])("%s mode: someone with history and an empty period is not", async (mode) => {
    await open({ mode, running: true, history: true, today: MARCH });
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(welcome()).toBeNull();
  });

  it.each(["days", "term"])("%s mode: someone with history and no period running is not", async (mode) => {
    await open({ mode, running: false, history: true });
    expect(welcome()).toBeNull();
    expect(checklist()).toBeNull();
  });

  // ADR 0015: the welcome's title greets by display name, as Home does.
  it("a new user with a display name is welcomed by it", async () => {
    await open({ displayName: "Mei Ling" });
    const card = tourCards().find((d) => d.textContent.includes("Welcome, Mei Ling"));
    expect(card).toBeTruthy();
    expect(card.textContent).not.toContain("shaunteo");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Welcome, Mei Ling");
  });

  it("someone with entries this month is not", async () => {
    await open(RETURNING);
    expect(welcome()).toBeNull();
  });

  it("waits while the stats are loading", async () => {
    await open({ overrides: { fetchHomeStats: never } });
    expect(tourCards()).toHaveLength(0);
    expect(checklist()).toBeNull();
  });

  it("does not fire when the stats fail to load", async () => {
    await open({ overrides: { fetchHomeStats: broken } });
    expect(screen.getByText("Couldn't Load Your Stats")).toBeInTheDocument();
    expect(tourCards()).toHaveLength(0);
    expect(checklist()).toBeNull();
  });

  it("Not Now: closes it, starts nothing else on this visit, and stays closed on reload", async () => {
    const acct = await open();
    await press("Not Now");
    await settle(1500);
    expect(tourCards()).toHaveLength(0);
    expect(checklist()).toBe("Three");
    await reload(acct);
    expect(welcome()).toBeNull();
    expect(checklist()).toBe("Three");
  });

  it("Let's Go: opens the entry sheet on income, and is not offered again", async () => {
    const acct = await open();
    await press("Let's Go");
    await settle();
    expect(screen.getByRole("button", { name: "Enter an Amount" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Income" })).toHaveAttribute("aria-pressed", "true");
    await reload(acct);
    expect(welcome()).toBeNull();
  });
});

describe("one tour per visit", () => {
  it("finishing Home's tour starts nothing else until the next visit", async () => {
    await open(RETURNING);
    expect(tourCards()).toHaveLength(1);
    expect(card()).toHaveTextContent("Left to Spend");
    await finish();
    await settle(1500);
    expect(tourCards()).toHaveLength(0);
  });

  it("another page has its own tour on its first visit, and Home's does not replay", async () => {
    await open(RETURNING);
    await finish();
    await goTo("Transactions");
    expect(tourCards()).toHaveLength(1);
    expect(card()).toHaveTextContent("One Day at a Time");
    await finish();
    await goTo("Home");
    expect(tourCards().length).toBeLessThanOrEqual(1);
    expect(card()?.textContent ?? "").not.toContain("Left to Spend");
  });

  it.each([
    ["/transactions", "One Day at a Time"],
    ["/tracker", "Now or Before"],
    ["/plan", "Your Daily Budget, Live"],
    ["/friends", "Add Friends"],
    ["/more", "How You Budget"],
  ])("%s has a short tour the first time, and not the second", async (route, title) => {
    const acct = await open(RETURNING, route);
    expect(tourCards()).toHaveLength(1);
    expect(card()).toHaveTextContent(title);
    const steps = Number(/^\d+ of (\d+)/.exec(card().textContent)[1]);
    expect(steps).toBeLessThanOrEqual(5);
    await finish();
    await reload(acct, route);
    expect(card()?.textContent ?? "").not.toContain(title);
  });
});

describe("toasts hide while a tour runs", () => {
  // The suite runs without stylesheets, so the one rule is read from index.css.
  let style;
  beforeEach(() => {
    const css = readFileSync("src/index.css", "utf8");
    style = document.head.appendChild(document.createElement("style"));
    style.textContent = (css.match(/[^{}\n]*\[data-toast-viewport\][^{}]*\{[^{}]*\}/g) ?? []).join("\n");
  });
  afterEach(() => style.remove());
  const toasts = () => getComputedStyle(document.querySelector("[data-toast-viewport]")).visibility;

  it.each([
    ["the welcome card", {}],
    ["a page tour", RETURNING],
  ])("hidden under %s", async (_, options) => {
    await open(options);
    expect(card()).toBeInTheDocument();
    expect(toasts()).toBe("hidden");
  });

  it.each([
    ["Done", finish],
    ["Skip", () => press("Skip")],
    ["leaving the page mid-tour", () => goTo("Transactions").then(() => expect(tourCards()).toHaveLength(0))],
  ])("back after %s", async (_, end) => {
    await open(RETURNING);
    expect(toasts()).toBe("hidden");
    await end();
    expect(toasts()).not.toBe("hidden");
  });
});

describe("seen-state is stored on the account", () => {
  it.each([
    ["finishing", finish],
    ["skipping", () => press("Skip")],
  ])("%s a tour keeps it closed on another device", async (_, end) => {
    const acct = await open(RETURNING);
    await end();
    expect(acct.saved.tours.length).toBeGreaterThan(0);
    await reload(acct);
    expect(card()?.textContent ?? "").not.toContain("Left to Spend");
  });

  it("a save that fails neither breaks the page nor reopens the tour on this visit", async () => {
    await open({ ...RETURNING, overrides: { markTours: broken } });
    await finish();
    await settle(1500);
    expect(tourCards()).toHaveLength(0);
    expect(screen.getByText("Left to Spend This Month")).toBeInTheDocument();
  });

  it.each(["/", "/transactions", "/more"])("with tips off, %s starts no tour", async (route) => {
    await open({ ...RETURNING, toursOff: true }, route);
    expect(tourCards()).toHaveLength(0);
  });

  it("the Tips switch under More saves to the account", async () => {
    const acct = await open({ ...RETURNING, toursOff: true }, "/more");
    fireEvent.click(screen.getByRole("button", { name: /^Tours & Tips/ }));
    await settle(300);
    const tips = screen.getByRole("switch", { name: "Tips" });
    expect(tips).not.toBeChecked();
    fireEvent.click(tips);
    await settle(300);
    expect(acct.saved.toursOff).toBe(false);
  });

  it("Replay runs a tour that was already seen, even with tips off", async () => {
    await open({ ...RETURNING, toursOff: true, tours: ["home@1", "streak@1"] }, "/more");
    fireEvent.click(screen.getByRole("button", { name: /^Tours & Tips/ }));
    await settle(300);
    fireEvent.click(screen.getByRole("button", { name: /^Home.*Replay/ }));
    await settle(2000);
    expect(screen.getByText("Left to Spend This Month")).toBeInTheDocument();
    expect(card()).toHaveTextContent("Left to Spend");
  });
});

describe("the setup checklist is derived from the account's data", () => {
  // `tours: ["setup.begun"]` is an account that was welcomed as new.
  const begun = { tours: ["setup.begun"], toursOff: true };

  it.each([
    ["month", {}, "000"],
    ["month", { income: true }, "100"],
    ["month", { income: true, savings: 100 }, "110"],
    ["month", { spend: true }, "001"],
    ["days", {}, "0000"],
    ["days", { running: true }, "1000"],
    ["days", { running: true, income: true }, "1100"],
    ["days", { running: true, income: true, savings: 100 }, "1110"],
    ["term", {}, "0000"],
    ["term", { running: true }, "1000"],
    ["term", { running: true, income: true }, "1100"],
    ["term", { running: true, income: true, savings: 100 }, "1110"],
  ])("%s mode with %o ticks %s", async (mode, data, flags) => {
    await open({ ...begun, mode, ...data });
    expect(checklist()).toBe(mode === "month" ? "Three" : "Four");
    expect(doneFlags(mode)).toBe(flags);
  });

  it.each(["month", "days", "term"])("%s mode: a new user starts with nothing ticked", async (mode) => {
    await open({ mode, toursOff: true });
    expect(doneFlags(mode)).toMatch(/^0+$/);
  });

  it("an account that already had entries is not handed a checklist", async () => {
    await open({ income: true, toursOff: true });
    expect(checklist()).toBeNull();
  });

  it("skipping the savings step ticks it, on this device and the next", async () => {
    const acct = await open({ ...begun, income: true });
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await settle(300);
    expect(doneFlags("month")).toBe("110");
    await reload(acct);
    expect(doneFlags("month")).toBe("110");
  });

  it.each(["month", "days", "term"])("%s mode: with everything done, says so once and then goes", async (mode) => {
    const acct = await open({ mode, running: true, ...RETURNING, tours: ["setup.begun"] });
    expect(card()).toHaveTextContent("You're All Set");
    await press("Later");
    await settle();
    expect(checklist()).toBeNull();
    await reload(acct);
    expect(checklist()).toBeNull();
    expect(card()?.textContent ?? "").not.toContain("You're All Set");
  });

  it("a finished setup does not come back in a new, empty month", async () => {
    await open({ tours: ["setup.begun", "setup.done"], history: true, toursOff: true });
    expect(checklist()).toBeNull();
  });

  it("with tips off, a finished checklist goes away", async () => {
    await open({ ...begun, ...RETURNING });
    expect(screen.getByText("Left to Spend This Month")).toBeInTheDocument();
    expect(checklist()).toBeNull();
  });

  // The same account, finished in March and opened again in April.
  it.each([
    ["with tips off", true],
    ["closed before answering You're All Set", false],
  ])("a setup finished %s does not come back next month", async (_, toursOff) => {
    const march = await open({ ...RETURNING, tours: ["setup.begun"], toursOff });
    // What the account holds as the app is closed. Unmounting here would run
    // clean-up that swiping an app away never does.
    const stored = [...march.saved.tours];
    cleanup();
    localStorage.clear();
    await open({
      today: "2026-04-02", history: true, tours: stored, toursOff,
      overrides: { fetchPeriod: { mode: "month", status: "active", current: { ...window31, start: "2026-04-01", end: "2026-04-30", days: 30 }, previous: null, history: [], term: null, terms: [] } },
    });
    expect(screen.getByText("Welcome back, shaunteo")).toBeInTheDocument();
    expect(checklist()).toBeNull();
  });
});

describe("the setup checklist while its data is not there", () => {
  const begun = { tours: ["setup.begun"], toursOff: true };

  it.each(["days", "term"])("%s mode: a period that loads shows that mode's steps", async (mode) => {
    await open({ ...begun, mode });
    expect(checklist()).toBe("Four");
  });

  it.each([
    ["days", "still loading", never],
    ["days", "failed to load", broken],
    ["term", "still loading", never],
    ["term", "failed to load", broken],
  ])("%s mode with the period %s does not show the month steps", async (mode, _, fetchPeriod) => {
    await open({ ...begun, mode, overrides: { fetchPeriod } });
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    expect(pageText()).not.toContain("Log the money coming in this month");
  });
});

// Ticket 45: not knowing the period is said, with a way to try again.
describe("the setup checklist when the period failed to load", () => {
  const FAILED = "Couldn't Load Your Budget Period";

  it.each([
    ["a new user", { toursOff: true }],
    ["someone part-way through setup", { tours: ["setup.begun"], toursOff: true, income: true, running: true }],
  ])("tells %s, and shows that mode's steps after a retry", async (_, options) => {
    let down = true;
    const acct = account({ mode: "days", ...options });
    const real = acct.server.api.fetchPeriod;
    acct.server.api.fetchPeriod = vi.fn((...args) => (down ? broken() : real(...args)));
    setDeviceDate(MARCH);
    renderAt("/", acct.server);
    await settle();
    expect(screen.getByText(FAILED)).toBeInTheDocument();
    expect(checklist()).toBeNull();

    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    await settle();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    expect(checklist()).toBe("Four");
  });

  it("holds the welcome while the period is loading", async () => {
    await open({ mode: "days", overrides: { fetchPeriod: never } });
    expect(tourCards()).toHaveLength(0);
    expect(checklist()).toBeNull();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it("says it once to someone with no checklist to show", async () => {
    await open({ ...RETURNING, toursOff: true, overrides: { fetchPeriod: broken } });
    expect(screen.getAllByText(FAILED)).toHaveLength(1);
  });
});

describe("the streak card on a failed load (found while testing the checklist)", () => {
  it("does not ask for income that is already logged", async () => {
    await open({ income: true, spend: true, toursOff: true, overrides: { fetchStreak: broken } });
    expect(screen.getByText("Left to Spend This Month")).toBeInTheDocument();
    expect(pageText()).not.toContain("Add your income for this month");
  });
});

// Ticket 27 (ADR 0045 item 3): the add sheet opens over Home, so the guided
// first spend runs there from the + to the reward, without visiting the ledger.
describe("the guided first spend runs over Home", () => {
  // The guide's card, by its title.
  const titled = (title) => screen.queryAllByText(title, { exact: true })[0] ?? null;
  const onHome = () => document.querySelector('nav [aria-current="page"]')?.textContent?.trim() === "Home";

  it("+ opens the sheet in place, and the step completes back on Home", async () => {
    await open({ income: true, savings: 100, tours: ["setup.begun", "home", "streak"] });
    fireEvent.click(screen.getByRole("button", { name: /Log your first spend/ }));
    await settle();
    expect(titled("Tap + to Log a Spend"), pageText()).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Add a transaction" }));
    await settle();
    expect(onHome()).toBe(true);
    expect(titled("What Did It Cost?"), pageText()).not.toBeNull();

    // The guide hides the page behind it from the accessibility tree, so the
    // sheet's controls are found with hidden ones included.
    const sheet = () => within(screen.getByRole("dialog", { hidden: true }));
    fireEvent.click(sheet().getByRole("button", { name: /^Amount,/ , hidden: true }));
    await settle(300);
    fireEvent.click(sheet().getByRole("button", { name: "5" , hidden: true }));
    await settle(200);
    fireEvent.click(sheet().getByRole("button", { name: /^Use\b/ , hidden: true }));
    await settle(300);
    fireEvent.click(sheet().getByRole("button", { name: "Transport" , hidden: true }));
    await settle(300);
    fireEvent.click(sheet().getByRole("button", { name: "Add Expense" , hidden: true }));
    await settle();

    expect(onHome()).toBe(true);
    expect(titled("Logged!"), pageText()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "See My Budget", hidden: true }));
    await settle();
    expect(onHome()).toBe(true);
    expect(titled("Down It Goes"), pageText()).not.toBeNull();
  });
});
