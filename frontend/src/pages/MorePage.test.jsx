// MorePage is the app's most complex screen and had no test. These cover the
// page-level logic added recently that nothing else exercises: the budget-mode
// switch is a two-step commit (tapping a mode must not change it), sheets can be
// opened by name from another page via navigation state (and that state is
// consumed so a reload won't re-open them), and a sheet reached that way returns
// the reader to where they came from when it closes.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

const navigate = vi.fn();
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => navigate,
}));

const setPeriodMode = vi.fn(() => Promise.resolve());
vi.mock("@/api/endpoints", () => ({
  updateProfile: vi.fn(() => Promise.resolve()),
  deleteAccount: vi.fn(() => Promise.resolve()),
  setMonthlySavings: vi.fn(() => Promise.resolve()),
  setPeriodMode: (...a) => setPeriodMode(...a),
  startPeriod: vi.fn(() => Promise.resolve()),
  updatePeriod: vi.fn(() => Promise.resolve()),
  deletePeriod: vi.fn(() => Promise.resolve()),
  startTerm: vi.fn(() => Promise.resolve()),
  updateTerm: vi.fn(() => Promise.resolve()),
  deleteTerm: vi.fn(() => Promise.resolve()),
  // No server keys, so the notifications row stays out of these tests.
  fetchPushKey: vi.fn(() => Promise.resolve({ publicKey: null })),
  fetchPushSubscription: vi.fn(() => Promise.resolve(null)),
  savePushSubscription: vi.fn(() => Promise.resolve()),
  removePushSubscription: vi.fn(() => Promise.resolve()),
  sendTestPush: vi.fn(() => Promise.resolve()),
}));

const refresh = vi.fn(() => Promise.resolve());
const periodRefresh = vi.fn(() => Promise.resolve());
let mockIsDemo = false;
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { username: "shaun", savingsByMonth: {}, repeatSavings: false, isDemo: mockIsDemo },
    refresh,
    logout: vi.fn(),
    clearSession: vi.fn(),
  }),
}));

let mockPeriod;
vi.mock("@/hooks/useBudgetPeriod", () => ({ useBudgetPeriod: () => mockPeriod }));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ isDark: true, setTheme: vi.fn() }),
}));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
// A phone unless a test says otherwise; the vibration switch only exists there.
let mockCoarse = true;
vi.mock("@/hooks/useCoarsePointer", () => ({ useCoarsePointer: () => mockCoarse }));
// Not an iPhone unless a test says so; only iOS offers the Home Screen icon.
let mockIos = false;
vi.mock("@/lib/appIcon", async (importOriginal) => ({
  ...(await importOriginal()),
  canChooseAppIcon: () => mockIos,
}));
vi.mock("@/hooks/useAccounts", () => ({ useAccounts: () => ({ active: [] }) }));
vi.mock("@/hooks/useCategories", () => ({ useCategories: () => ({ custom: [] }) }));
vi.mock("@/hooks/useRecurring", () => ({
  useRecurring: () => ({
    rules: [],
    addRule: vi.fn(),
    updateRule: vi.fn(),
    removeRule: vi.fn(),
  }),
}));
// The account/category/recurring sheets have their own tests; stub them so this
// file exercises only MorePage's own logic.
vi.mock("@/components/AccountsSheet", () => ({ default: () => null }));
vi.mock("@/components/CategoriesSheet", () => ({ default: () => null }));
vi.mock("@/components/RecurringSheet", () => ({ default: () => null }));

import MorePage from "@/pages/MorePage";

const monthPeriod = () => ({
  mode: "month",
  noun: "month",
  status: "active",
  current: {
    id: "m",
    start: "2026-09-01",
    end: "2026-09-30",
    days: 30,
    daysLeft: 21,
    savings: 0,
    savesTotal: 3,
  },
  previous: null,
  history: [],
  term: null,
  refresh: periodRefresh,
});

const renderAt = (entry = "/more") =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <MorePage />
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();
  mockPeriod = monthPeriod();
  mockCoarse = true;
  mockIos = false;
});

describe("switching budget mode", () => {
  it("proposes on tap and only commits on an explicit confirm", async () => {
    const user = userEvent.setup();
    renderAt("/more");
    await user.click(screen.getByRole("button", { name: /Budget Period/ }));

    // Tapping a different mode must not change anything on its own — that was
    // the bug: one tap fired the PUT and re-scored the streak.
    await user.click(await screen.findByRole("button", { name: "Days" }));
    expect(setPeriodMode).not.toHaveBeenCalled();

    // A confirm step appears; confirming is what commits.
    await user.click(screen.getByRole("button", { name: "Switch" }));
    expect(setPeriodMode).toHaveBeenCalledWith("days");
  });

  it("drops the pending switch on cancel", async () => {
    const user = userEvent.setup();
    renderAt("/more");
    await user.click(screen.getByRole("button", { name: /Budget Period/ }));
    await user.click(await screen.findByRole("button", { name: "Days" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("button", { name: "Switch" })).not.toBeInTheDocument();
    expect(setPeriodMode).not.toHaveBeenCalled();
  });
});

describe("the savings target sheet", () => {
  const openSavings = async () => {
    const user = userEvent.setup();
    renderAt("/more");
    await user.click(screen.getByRole("button", { name: /Savings Target/ }));
    return screen.findByRole("dialog");
  };

  it("says a term month's target leaves the allowance when the month ends", async () => {
    mockPeriod = { ...monthPeriod(), mode: "term" };
    const sheet = await openSavings();
    // ADR 0036: a term month has no income of its own to reserve from.
    expect(
      within(sheet).getByText(
        "Reserved from this month's allowance first. At month end it counts as saved."
      )
    ).toBeInTheDocument();
    expect(sheet).not.toHaveTextContent(/income first/);
  });

  it("keeps reserving from income in month mode", async () => {
    const sheet = await openSavings();
    expect(
      within(sheet).getByText(
        "Reserved from this month's income first. What's left sets your daily budget."
      )
    ).toBeInTheDocument();
    expect(sheet).not.toHaveTextContent(/allowance/);
  });

  it("says period's, not month's, in days mode", async () => {
    mockPeriod = { ...monthPeriod(), mode: "days" };
    const sheet = await openSavings();
    expect(
      within(sheet).getByText(
        "Reserved from this period's income first. What's left sets your daily budget."
      )
    ).toBeInTheDocument();
  });
});

describe("deep-linked sheets", () => {
  it("opens the sheet named in navigation state and consumes the state", async () => {
    renderAt({ pathname: "/more", state: { open: "period" } });

    expect(await screen.findByRole("dialog")).toHaveTextContent("Budget Period");
    // Consumed off the history entry so a reload won't silently re-open it.
    expect(navigate).toHaveBeenCalledWith("/more", { replace: true, state: null });
  });

  it("returns to the origin when a deep-linked sheet is closed", async () => {
    const user = userEvent.setup();
    renderAt({ pathname: "/more", state: { open: "period" } });
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    // navigate(-1) hands the reader back to the page whose CTA sent them here.
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(-1));
  });

  it("stays put when a sheet opened from the menu itself is closed", async () => {
    const user = userEvent.setup();
    renderAt("/more");
    await user.click(screen.getByRole("button", { name: /Budget Period/ }));
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    // No deep link, so no auto-return.
    expect(navigate).not.toHaveBeenCalledWith(-1);
  });
});

describe("the vibration setting", () => {
  it("is on by default on a phone", () => {
    renderAt();
    expect(screen.getByRole("switch", { name: /Vibration/ })).toHaveAttribute("aria-checked", "true");
  });

  it("turns off with one tap, and stays off on this device", async () => {
    const user = userEvent.setup();
    const { unmount } = renderAt();
    await user.click(screen.getByRole("switch", { name: /Vibration/ }));
    expect(screen.getByRole("switch", { name: /Vibration/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Off on this device")).toBeInTheDocument();

    unmount();
    renderAt();
    expect(screen.getByRole("switch", { name: /Vibration/ })).toHaveAttribute("aria-checked", "false");
  });

  it("isn't offered on a computer, which has nothing to vibrate", () => {
    mockCoarse = false;
    renderAt();
    expect(screen.queryByRole("switch", { name: /Vibration/ })).not.toBeInTheDocument();
  });
});

describe("the app icon setting", () => {
  it("is offered on an iPhone, showing the icon it will add", () => {
    mockIos = true;
    renderAt();
    expect(screen.getByRole("button", { name: /App Icon/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Wallet" })).toBeInTheDocument();
  });

  it("isn't offered where the page can't set the Home Screen icon", () => {
    renderAt();
    expect(screen.queryByRole("button", { name: /App Icon/ })).not.toBeInTheDocument();
  });

  it("shows the new pick once its sheet closes", async () => {
    mockIos = true;
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole("button", { name: /App Icon/ }));
    await user.click(await screen.findByRole("button", { name: "Piggy Bank" }));
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(await screen.findByRole("img", { name: "Piggy Bank" })).toBeInTheDocument();
  });
});

describe("Friends in the demo (ADR 0006)", () => {
  beforeEach(() => {
    mockPeriod = monthPeriod();
  });
  afterEach(() => {
    mockIsDemo = false;
  });

  it("opens Friends for a real account", () => {
    renderAt();
    expect(screen.getByRole("button", { name: /Friends/ })).toBeInTheDocument();
    expect(screen.queryByText("Not available in the demo")).not.toBeInTheDocument();
  });

  it("shows a demo a plain status instead of a row that leads to failures", () => {
    mockIsDemo = true;
    renderAt();
    expect(screen.getByText("Not available in the demo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Friends/ })).not.toBeInTheDocument();
  });
});

describe("when the budget period isn't known", () => {
  const guess = (failed, refresh = vi.fn()) => ({
    ...monthPeriod(),
    noun: "period",
    current: null,
    unknown: true,
    failed,
    refresh,
  });

  it("names no mode on either budget row, and a tap retries", async () => {
    const refresh = vi.fn();
    mockPeriod = guess(true, refresh);
    renderAt();
    const row = screen.getByRole("button", { name: /Budget Period/ });
    expect(row).toHaveTextContent("Couldn't load");
    expect(row).not.toHaveTextContent(/Month|Resets/);
    const savings = screen.getByRole("button", { name: /Savings Target/ });
    expect(savings).toHaveTextContent("Couldn't load");
    await userEvent.setup().click(row);
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says it is loading until the period answers", () => {
    mockPeriod = guess(false);
    renderAt();
    expect(screen.getByRole("button", { name: /Budget Period/ })).toHaveTextContent("Loading…");
  });
});

// Short enough to be read whole on a 375px phone (ADR 0033).
describe("row subtitles", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 8, 10, 12));
  });
  afterEach(() => vi.useRealTimers());

  it("says what the Plan row is for", () => {
    renderAt("/more");
    expect(screen.getByText("What today's spending leaves ahead")).toBeInTheDocument();
  });

  it("says the month's savings target is reserved", () => {
    renderAt("/more");
    expect(screen.getByText("September · reserved")).toBeInTheDocument();
  });

  // A term month's savings follow the month path.
  it("says the same in term mode", () => {
    mockPeriod = { ...monthPeriod(), mode: "term" };
    renderAt("/more");
    expect(screen.getByText("September · reserved")).toBeInTheDocument();
  });

  it("says a running period's savings target is reserved", () => {
    const base = monthPeriod();
    mockPeriod = { ...base, mode: "days", current: { ...base.current, start: "2026-09-05", end: "2026-10-04" } };
    renderAt("/more");
    expect(screen.getByText("5 Sep – 4 Oct · reserved")).toBeInTheDocument();
  });
});

describe("the budget rows' meta lines keep their whole wording (ADR 0035, tickets 84 and 88)", () => {
  const daysPeriod = (extra = {}) => ({
    ...monthPeriod(),
    mode: "days",
    noun: "period",
    current: {
      ...monthPeriod().current,
      start: "2026-11-21",
      end: "2027-02-18",
      days: 90,
      savings: 1000000000,
    },
    ...extra,
  });

  it("shows a days period across New Year with its reserved, in a line that wraps", () => {
    mockPeriod = daysPeriod();
    renderAt("/more");
    const meta = screen.getByText("21 Nov 2026 – 18 Feb 2027 · reserved");
    expect(meta.className).toMatch(/line-clamp-2/);
    expect(meta.className).not.toMatch(/\btruncate\b/);
  });

  it("says a lapsed days period ended, in a line that wraps", () => {
    mockPeriod = daysPeriod({ status: "lapsed", current: null });
    renderAt("/more");
    const meta = screen.getByText("Ended — start the next one");
    expect(meta.className).toMatch(/line-clamp-2/);
  });

  it("says a lapsed term ended, in a line that wraps", () => {
    mockPeriod = daysPeriod({ mode: "term", status: "lapsed", current: null });
    renderAt("/more");
    const meta = screen.getByText("Ended — set up the next one");
    expect(meta.className).toMatch(/line-clamp-2/);
  });
});

describe("the profile header wraps a long name and email (ADR 0035, ticket 42)", () => {
  it("wraps both to two lines instead of cutting them", () => {
    renderAt("/more");
    const name = screen.getByRole("heading", { level: 1 });
    expect(name.className).toMatch(/line-clamp-2/);
    expect(name.className).not.toMatch(/\btruncate\b/);
  });
});
