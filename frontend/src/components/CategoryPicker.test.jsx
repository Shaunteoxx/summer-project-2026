// The chosen category in the entry form: the grid tile, and past twelve
// categories the field and its list. All three tint themselves with the
// category's colour, so all three have to follow the theme.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { EXPENSE_CATEGORIES } from "@/lib/categories";
import { expectColor } from "@/test/themeColor";

let mockCategories = EXPENSE_CATEGORIES;
vi.mock("@/hooks/useCategories", () => ({
  useCategories: () => ({
    categoriesByType: { expense: mockCategories },
    getCategory: (name) => mockCategories.find((c) => c.name === name) ?? { name, color: "#6B6F74", icon: () => null },
    addCategory: vi.fn(),
  }),
}));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));

import { CategoryPicker } from "@/components/EntryFields";

const show = (value, picker = {}) =>
  render(
    <CategoryPicker
      idPrefix="t"
      type="expense"
      value={value}
      onChange={() => {}}
      picker={{ showNew: false, listOpen: false, ...picker }}
    />
  );

const follows = (el) => {
  expectColor(expect, el.style.color, "light", "#CC624E");
  expectColor(expect, el.style.color, "dark", "#FE9580");
};

// The tint behind the glyph has to be mixed from the same token, not a hex.
const tinted = (el) =>
  expect(el.getAttribute("style")).toContain("color-mix(in srgb, hsl(var(--cat-food)) 15%, transparent)");

describe("CategoryPicker colour", () => {
  it("follows the theme on the selected grid chip", () => {
    mockCategories = EXPENSE_CATEGORIES;
    show("F & B");
    const chip = screen.getByRole("button", { name: "F & B" }).firstChild;
    follows(chip);
    tinted(chip);
  });

  it("follows the theme on the field and its list, once there are too many for the grid", () => {
    mockCategories = [
      ...EXPENSE_CATEGORIES,
      ...Array.from({ length: 8 }, (_, i) => ({ name: `Own ${i}`, color: "#CA5D76", custom: true, icon: () => null })),
    ];
    show("F & B", { listOpen: true });
    const [field, row] = screen.getAllByRole("button", { name: "F & B" });
    for (const button of [field, row]) {
      follows(button.firstChild);
      tinted(button.firstChild);
    }
    // A category of the user's own keeps its colour in both themes.
    const own = screen.getByRole("button", { name: "Own 0" }).firstChild;
    expectColor(expect, own.style.color, "dark", "#CA5D76");
  });
});

// Ticket 28, ADR 0039: the tiles clamp a long name, so the chosen category's
// full name is written under the grid. The line is always there, empty until a
// pick, so the first pick moves nothing below it. jsdom has no layout, so the
// reserved height is pinned as a class and measured in the real app.
describe("CategoryPicker full name under the grid", () => {
  const nameLine = () => document.getElementById("t-category-name");

  it("is an empty line of reserved height while nothing is chosen", () => {
    mockCategories = EXPENSE_CATEGORIES;
    show("");
    expect(nameLine()).toBeEmptyDOMElement();
    expect(nameLine()).toHaveClass("min-h-4");
  });

  it("shows a built-in category's full name, not its tile's short form", () => {
    mockCategories = EXPENSE_CATEGORIES;
    const entertainment = EXPENSE_CATEGORIES.find((c) => c.short);
    show(entertainment.name);
    expect(nameLine()).toHaveTextContent(entertainment.name);
    expect(nameLine()).toHaveClass("min-h-4");
  });

  it("shows a custom category's full name", () => {
    mockCategories = [
      ...EXPENSE_CATEGORIES.slice(0, 3),
      { name: "Physiotherapy appts 2026", color: "#CA5D76", custom: true, icon: () => null },
    ];
    show("Physiotherapy appts 2026");
    expect(nameLine()).toHaveTextContent("Physiotherapy appts 2026");
  });

  it("is not there in the list form, where the field already shows the name", () => {
    mockCategories = [
      ...EXPENSE_CATEGORIES,
      ...Array.from({ length: 8 }, (_, i) => ({ name: `Own ${i}`, color: "#CA5D76", custom: true, icon: () => null })),
    ];
    show("Own 0");
    expect(nameLine()).toBeNull();
  });
});

// Ticket 119, ADR 0035: at 200% text five columns and a fixed 28px name box
// cut the names to a few letters. jsdom has no layout, so the rules are pinned
// as classes; the columns and lines themselves are measured in the real app.
describe("CategoryPicker grid at large text", () => {
  const grid = () => screen.getByRole("button", { name: "Transport" }).parentElement;

  it("has at most five columns, and fewer once the text outgrows them", () => {
    mockCategories = EXPENSE_CATEGORIES;
    show("");
    // Ticket 127. At normal size the narrowest column is a fifth of the row less
    // 4px of air (so five hold at any width, with room to spare, not by the
    // browser rounding). em is the tile's own 12px: the floor is 0 until the
    // text is bigger than that, then 6em - 20px, i.e. 124px at 200%.
    expect(grid()).toHaveClass(
      "text-[12px]",
      "grid-cols-[repeat(auto-fill,minmax(max(calc((100%_-_20px)/5),clamp(0px,calc((1em_-_12px)*1000),calc(6em_-_20px))),1fr))]"
    );
  });

  it("lets a name's box grow to two lines of whatever size is drawn", () => {
    mockCategories = EXPENSE_CATEGORIES;
    show("");
    const name = screen.getByRole("button", { name: "Transport" }).lastElementChild;
    expect(name).toHaveClass("line-clamp-2", "min-h-7");
    expect(name).not.toHaveClass("h-7");
  });
});
