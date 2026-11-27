// The tile on every entry. Its colour has to follow the theme: the light hex on
// a charcoal card is the muddy version of the palette.
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";

import CategoryIcon from "@/components/CategoryIcon";
import { getCategory, categoryColor, CATEGORY_COLORS_DARK, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/categories";
import { expectColor } from "@/test/themeColor";

const tileColor = (category) =>
  render(<CategoryIcon category={category} />).container.firstChild.style.color;

describe("CategoryIcon", () => {
  it("shows a built-in category's colour for each theme", () => {
    const color = tileColor(getCategory("F & B"));
    expectColor(expect, color, "light", "#CC624E");
    expectColor(expect, color, "dark", "#FE9580");
  });

  it.each([
    ["an unknown or deleted category", getCategory("Gone")],
    ["no category at all", undefined],
  ])("shows the theme's grey for %s", (_, category) => {
    const color = tileColor(category);
    expectColor(expect, color, "light", "#6B6F74");
    expectColor(expect, color, "dark", "#96979C");
  });

  it.each(["#CA5D76", "#6B6F74"])("keeps a custom category's chosen %s in both themes", (hex) => {
    const color = tileColor({ name: "Gym", color: hex, custom: true });
    expectColor(expect, color, "light", hex);
    expectColor(expect, color, "dark", hex);
  });

  // A custom colour that happens to equal the light grey is still the owner's.
  it("keeps it in the chart's resolved colour too", () => {
    expect(categoryColor({ name: "Gym", color: "#6B6F74", custom: true }, true)).toBe("#6B6F74");
  });

  // The chart can't use the CSS tokens, so the dark hexes live in JS too.
  it("agrees with the dark palette the chart reads, for every built-in", () => {
    for (const c of [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]) {
      const color = tileColor(c);
      expectColor(expect, color, "light", c.color);
      expectColor(expect, color, "dark", CATEGORY_COLORS_DARK[c.name]);
    }
  });
});
