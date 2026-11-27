// The category chart is SVG, which can't read the CSS tokens, so it is handed
// resolved colours. Those have to change with the theme, while the page is open.
import { describe, it, expect, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-09-06",
}));

const txn = (category, amount) => ({
  _id: category,
  date: "2026-09-02T00:00:00.000Z",
  type: "expense",
  amount,
  category,
  description: category,
});
vi.mock("@/api/endpoints", () => ({
  fetchTransactions: vi.fn(async () => [
    txn("F & B", 30),
    txn("Deleted one", 20),
    txn("Gym", 10),
  ]),
  fetchStreak: vi.fn(async () => ({ periodDays: [], today: { budget: 46.51 } })),
  setMonthlySavings: vi.fn(),
  updatePeriod: vi.fn(),
  updateTerm: vi.fn(),
}));

const user = {
  savingsByMonth: {},
  customCategories: [{ id: "c1", name: "Gym", type: "expense", color: "#CA5D76" }],
};
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user, refresh: vi.fn() }) }));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value) => value }));
const period = {
  loading: false,
  mode: "month",
  noun: "month",
  status: "active",
  current: { id: "m", start: "2026-09-01", end: "2026-09-30", days: 30, daysLeft: 25, savings: 0 },
  term: null,
  history: [],
  refresh: vi.fn(),
};
vi.mock("@/hooks/useBudgetPeriod", () => ({ useBudgetPeriod: () => period }));

import TrackerPage from "@/pages/TrackerPage";
import { ThemeProvider, useTheme } from "@/hooks/useTheme";
import { CategoriesProvider } from "@/hooks/useCategories";

let toggle;
function Toggle() {
  toggle = useTheme().toggleTheme;
  return null;
}

// The ring's arcs and the dots in the list beside it, largest category first.
const chartColors = () => {
  const card = screen.getByRole("heading", { name: "Spending by Category" }).parentElement;
  return {
    arcs: [...card.querySelectorAll("circle")].map((c) => c.getAttribute("stroke")),
    dots: [...card.querySelectorAll("dt > span:first-child")].map((d) => d.style.background),
  };
};

const rgb = (hex) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const expected = (hexes) => ({ arcs: hexes, dots: hexes.map(rgb) });

describe("the category chart's colours", () => {
  it("follow the theme, including a switch while the page is open", async () => {
    localStorage.setItem("bnm_theme", "light");
    render(
      <ThemeProvider>
        <CategoriesProvider>
          <MemoryRouter>
            <TrackerPage />
            <Toggle />
          </MemoryRouter>
        </CategoriesProvider>
      </ThemeProvider>
    );
    await screen.findByRole("heading", { name: "Spending by Category" });

    // F & B, the deleted category's grey, then the user's own colour.
    expect(chartColors()).toEqual(expected(["#CC624E", "#6B6F74", "#CA5D76"]));

    act(() => toggle());
    expect(chartColors()).toEqual(expected(["#FE9580", "#96979C", "#CA5D76"]));

    act(() => toggle());
    expect(chartColors()).toEqual(expected(["#CC624E", "#6B6F74", "#CA5D76"]));
  });
});
