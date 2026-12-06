// The held space is the height the card last drew on this device, so Home's
// Recent doesn't move when it draws (tickets 112 and 113, ADR 0041).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

const fetchStreak = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchStreak: (...args) => fetchStreak(...args),
  restoreStreak: vi.fn(),
}));
vi.mock("@/lib/earlyLoad", () => ({ takeEarly: () => null }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useBudgetPeriod", () => ({
  useBudgetPeriod: () => ({ noun: "period", mode: "days", loading: false }),
}));

import StreakCard from "@/components/StreakCard";

const streak = {
  hasData: true,
  hasIncome: true,
  overspentBy: 0,
  periodSavings: 150,
  periodStatus: "active",
  period: { start: "2026-08-01", end: "2026-12-29", days: 151, daysLeft: 106, savesTotal: 15 },
  currentStreak: 5,
  longestStreak: 365,
  today: { spent: 10, budget: 40, remaining: 30, within: true },
  savesLeftThisPeriod: 15,
  restore: null,
  last7: [],
};

const signIn = (id) => localStorage.setItem("bnm_token", `h.${btoa(JSON.stringify({ id }))}.s`);

// jsdom lays nothing out: every box is as wide as the "screen" and as tall as
// the card under test says it drew.
let width;
let height;
let textSize;
beforeEach(() => {
  localStorage.clear();
  fetchStreak.mockReset();
  width = 343;
  height = 321.5;
  textSize = document.createElement("style");
  document.head.appendChild(textSize);
  setTextSize(16);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ width, height }));
  signIn("alice");
});
afterEach(() => {
  textSize.remove();
  vi.restoreAllMocks();
});
function setTextSize(px) {
  textSize.textContent = `.text-\\[16px\\] { font-size: ${px}px; }`;
}

/** A visit where the card loads and draws. */
async function visit(data = streak, drawn = "$30.00 left to spend today") {
  fetchStreak.mockResolvedValue(data);
  const view = render(<StreakCard />);
  await screen.findByText(drawn);
  view.unmount();
}

/** The height held while the next visit's request is still out. */
function held() {
  fetchStreak.mockReturnValue(new Promise(() => {}));
  const view = render(<StreakCard />);
  const style = view.container.firstChild.style.height;
  view.unmount();
  return style;
}

describe("the held space on a second visit", () => {
  it("holds nothing of its own on a first visit", () => {
    expect(held()).toBe("");
  });

  it("holds the height the card last drew", async () => {
    await visit();
    expect(held()).toBe("321.5px");
  });

  it("follows the card when it draws at a new height", async () => {
    await visit();
    height = 340;
    await visit();
    expect(held()).toBe("340px");
  });

  it("remembers the card with no income too", async () => {
    height = 210;
    await visit({ ...streak, hasIncome: false }, "Start a Spending Streak");
    expect(held()).toBe("210px");
  });

  it("holds nothing at another width", async () => {
    await visit();
    width = 288;
    expect(held()).toBe("");
  });

  it("holds nothing at another text size", async () => {
    await visit();
    setTextSize(32);
    expect(held()).toBe("");
  });

  it("never gives one account another's height", async () => {
    await visit();
    signIn("bob");
    expect(held()).toBe("");
    height = 400;
    await visit();
    signIn("alice");
    expect(held()).toBe("321.5px");
  });

  it("holds nothing signed out", async () => {
    await visit();
    localStorage.removeItem("bnm_token");
    expect(held()).toBe("");
  });

  it("doesn't remember a failed load", async () => {
    fetchStreak.mockRejectedValue(new Error("Network Error"));
    const view = render(<StreakCard />);
    await screen.findByText("Couldn't Load Your Streak");
    view.unmount();
    expect(held()).toBe("");
  });

  it.each(["abc", "[321]", '{"h":321}', "-40", "0", "1e9", "Infinity", ""])(
    "ignores a stored %j",
    async (junk) => {
      await visit();
      const key = Object.keys(localStorage).find((k) => k !== "bnm_token" && k.includes("alice"));
      localStorage.setItem(key, junk);
      expect(held()).toBe("");
    }
  );

  it("still loads and draws when storage refuses", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    await visit();
    expect(held()).toBe("");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(held()).toBe("");
  });
});
