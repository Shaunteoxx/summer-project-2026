import { describe, it, expect } from "vitest";
import { fitSize, fitCss, shortMoney, textWidth, AMOUNT_FLOOR } from "@/lib/fit";

describe("fitSize", () => {
  it("keeps the full size when the amount fits", () => {
    expect(fitSize("$12.50", 80, 22)).toBe(22);
  });
  it("steps down as the amount grows", () => {
    expect(fitSize("$4,900.00", 80, 22)).toBe(14);
  });
  it("never goes below 12px: it says so with null instead", () => {
    expect(fitSize("$123,456,789.10", 80, 22)).toBeNull();
    expect(AMOUNT_FLOOR).toBe(12);
  });
});

describe("fitCss", () => {
  it("floors at 12px and caps at the design size", () => {
    expect(fitCss("$1,162.75", { max: 16, reserve: 64 })).toBe(
      "clamp(12px, calc((100cqw - 64px) / 5.40), 16px)"
    );
  });
});

describe("fitCss with a reserve that is a CSS length", () => {
  it("takes a calc-able expression as it is, so a variable can be part of it", () => {
    expect(fitCss("$1,162.75", { max: 14, reserve: "(86px + var(--row-floor, 80px))" })).toBe(
      "clamp(12px, calc((100cqw - (86px + var(--row-floor, 80px))) / 5.40), 14px)"
    );
  });
});

describe("shortMoney (chart axes)", () => {
  it.each([
    [0, "$0"],
    [950, "$950"],
    [1000, "$1K"],
    [1500, "$1.5K"],
    [95000000, "$95M"],
    [380000000, "$380M"],
    [999960, "$1M"],
    [2500000000, "$2.5B"],
    [-1200, "-$1.2K"],
    // A chart topping out under a few dollars needs its fractions.
    [0.25, "$0.25"],
    [0.5, "$0.5"],
    [0.75, "$0.75"],
    [1, "$1"],
    [2.5, "$2.5"],
    [12.5, "$12.5"],
    [999.5, "$999.5"],
    // Never a negative zero.
    [-0.3, "-$0.3"],
    [-0.004, "$0"],
    [-0, "$0"],
  ])("%s reads %s", (n, text) => expect(shortMoney(n)).toBe(text));

  it("keeps a 0 to 1 axis's ticks distinct", () => {
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(shortMoney);
    expect(new Set(ticks).size).toBe(5);
  });
});

describe("textWidth", () => {
  it("estimates a line's width at the same 0.6em a character as fitSize", () => {
    expect(textWidth("$1,238.94", 20)).toBeCloseTo(108);
    expect(textWidth("", 20)).toBe(0);
  });

  it("scales with the size, so zoomed text measures wider", () => {
    expect(textWidth("97% of the month passed", 24)).toBe(2 * textWidth("97% of the month passed", 12));
  });
});
