// ADR 0035 at the card level: amounts are never cut, names wrap to two lines.
// jsdom has no layout, so the pixel proof lives in the real-app check; these
// pin the structure that proof depends on.
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value) => value }));

import CategoryCard from "@/components/CategoryCard";
import SavedVsSpentCard from "@/components/SavedVsSpentCard";
import TermCard from "@/components/TermCard";

const colors = { saved: "#0a0", reserved: "#0aa", spent: "#888" };

describe("the savings ring's figures", () => {
  it("lets labels wrap to two lines instead of truncating", () => {
    render(
      <SavedVsSpentCard
        saved={590.15} spent={9.85} percentageSaved={98} hasData colors={colors}
        total={800} reserved={200} left={590.15} percentLeft={98}
      />
    );
    const label = screen.getByText("Left to Spend");
    expect(label.className).toMatch(/line-clamp-2/);
    expect(label.className).not.toMatch(/\btruncate\b/);
  });

  it("keeps every amount whole, however large", () => {
    render(
      <SavedVsSpentCard
        saved={0} spent={900000000} percentageSaved={0} hasData colors={colors}
        total={987654321.12} reserved={50000000} left={37654321.12} percentLeft={43}
      />
    );
    for (const text of ["$900,000,000.00", "$987,654,321.12", "$50,000,000.00", "$37,654,321.12"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });
});

describe("the category ring", () => {
  const cats = (name, value) => [{ name, value, color: "#c66" }];

  it("keeps an ordinary total in the ring", () => {
    render(<CategoryCard byCategory={cats("Food", 9.85)} spent={9.85} emptyNoun="month" />);
    expect(screen.queryByText(/spent in total/)).not.toBeInTheDocument();
  });

  it("moves a total too big for the ring to its own line, whole", () => {
    render(
      <CategoryCard byCategory={cats("Food", 60000000)} spent={60000000} emptyNoun="month" />
    );
    expect(screen.getByText("$60,000,000.00 spent in total")).toBeInTheDocument();
  });

  it("wraps a long category name to two lines rather than truncating", () => {
    render(
      <CategoryCard
        byCategory={cats("Entertainment Recreation Subscriptions", 12)}
        spent={12}
        emptyNoun="month"
      />
    );
    const name = screen.getByText("Entertainment Recreation Subscriptions");
    expect(name.className).toMatch(/line-clamp-2/);
    expect(name.className).not.toMatch(/\btruncate\b/);
    expect(screen.getAllByText("$12.00").length).toBeGreaterThan(0);
  });
});

describe("the allowance card's month cells", () => {
  const cycle = (start, funding) => ({ start, funding });
  const render6 = (funding) =>
    render(
      <TermCard
        term={{ start: "2026-07-01", end: "2026-12-31", income: funding * 6, spent: 0, left: funding * 6 }}
        current={{ start: "2026-09-01", cycle: 3, cycles: 6, funding }}
        cycles={["07", "08", "09", "10", "11", "12"].map((m) => cycle(`2026-${m}-01`, funding))}
      />
    );
  const grid = (amount) => screen.getAllByText(amount)[0].closest("div").parentElement;

  it("keeps three across for ordinary amounts", () => {
    render6(1272.25);
    expect(grid("$1,272.25").className).toMatch(/grid-cols-3/);
  });

  it("drops to fewer columns rather than cutting a big amount", () => {
    render6(100000000);
    expect(grid("$100,000,000.00").className).toMatch(/grid-cols-1/);
    expect(within(grid("$100,000,000.00")).getAllByText("$100,000,000.00").length).toBe(6);
  });
});
