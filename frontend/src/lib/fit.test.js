import { describe, it, expect } from "vitest";
import { fitSize, fitBesideCss, fitPairCss, fitCss, shortMoney, textWidth, axisWidth, tickLabels, AMOUNT_FLOOR, stepBy, fitScaledCss } from "@/lib/fit";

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

describe("axisWidth", () => {
  it("keeps the 48px axis for ordinary labels at the normal size", () => {
    expect(axisWidth(["$950", "$100M", "$1.5K"], 1)).toBe(48);
  });

  it("grows with the text, so a label drawn twice as big still fits whole", () => {
    // "$750M" is 5 characters: 36px at 12px, 72px at twice that, 10% over for
    // the wide capitals, plus 8px of air.
    expect(axisWidth(["$750M"], 2)).toBe(88);
  });

  it("is sized by the longest label", () => {
    expect(axisWidth(["$5", "$1.25B"], 2)).toBeGreaterThan(axisWidth(["$5", "$500"], 2));
  });
});

describe("tickLabels", () => {
  it("guesses the labels a nice axis up to `top` will print, two digits at most", () => {
    expect(tickLabels(987654321.12)).toEqual(["$250M", "$490M", "$740M", "$990M", "$1.2B"]);
    expect(tickLabels(0)).toEqual(["$0", "$0", "$0", "$0", "$0"]);
  });
});

describe("stepBy", () => {
  const steps = [[14, 28], [11, 34]];
  it("keeps the base value until the text passes the first step", () => {
    expect(stepBy("$1,000.00", steps, 46)).toBe(46);
    expect(stepBy("$100,000.00", steps, 46)).toBe(46);
  });
  it("takes the longest step the text is longer than", () => {
    expect(stepBy("$1,000,000.00", steps, 46)).toBe(34);
    expect(stepBy("$100,000,000.00", steps, 46)).toBe(28);
  });
});

// Ticket 93: beside its neighbours an amount may step down to 12px; once it has
// a line to itself it is full size again unless the whole line can't hold it.
describe("fitBesideCss", () => {
  // The font size a browser would take, in a container `width` px wide.
  const sizeAt = (text, width, scale) => {
    const css = fitBesideCss(text, { max: 15, reserve: 100, scale })
      .replaceAll("100cqw", String(width))
      .replaceAll("px", "")
      .replace(/calc|max|min/g, (name) => (name === "calc" ? "" : `Math.${name}`));
    return Function(`return ${css}`)();
  };
  const amount = "$1,000,000.00"; // 13 characters, 7.8em

  it("is full size where it fits beside", () => {
    expect(sizeAt(amount, 100 + 7.8 * 15)).toBeCloseTo(15);
  });

  it("steps down to stay beside", () => {
    expect(sizeAt(amount, 100 + 7.8 * 13)).toBeCloseTo(13);
  });

  it("is full size on its own line once 12px won't fit beside", () => {
    expect(sizeAt(amount, 100 + 7.8 * 11)).toBeCloseTo(15);
  });

  it("allows for text drawn bigger than normal", () => {
    // Twice the size: 7.8em takes the room 15.6em did, and the browser
    // doubles what this answers.
    expect(sizeAt(amount, 100 + 15.6 * 13, 2)).toBeCloseTo(13);
    expect(sizeAt(amount, 15.6 * 13, 2)).toBeCloseTo(13);
  });

  it("shrinks on its own line only when the whole width can't hold it", () => {
    expect(sizeAt(amount, 7.8 * 13)).toBeCloseTo(13);
    expect(sizeAt(amount, 7.8 * 5)).toBeCloseTo(12);
  });
});

// Ticket 107: two labelled figures that share a line step down together, and
// each is full size again once they stack.
describe("fitPairCss", () => {
  const sizeAt = (width, { text, other, label = 40, otherLabel = 90 }) => {
    const css = fitPairCss(text, { other, label, otherLabel, max: 19, gap: 12 })
      .replaceAll("100cqw", String(width))
      .replaceAll("px", "")
      .replace(/calc|max|min/g, (name) => (name === "calc" ? "" : `Math.${name}`));
    return Function(`return ${css}`)();
  };
  const spent = "$123,456.00"; // 11 characters, 6.6em
  const budget = "$100,000.00"; // the same

  it("gives both the one size at which they fit side by side", () => {
    const width = 12 + 13.2 * 15;
    expect(sizeAt(width, { text: spent, other: budget })).toBeCloseTo(15);
    expect(sizeAt(width, { text: budget, other: spent, label: 90, otherLabel: 40 })).toBeCloseTo(15);
  });

  it("leaves room for a label wider than its amount", () => {
    // "$20.00" is 3.6em: at 19px narrower than its 90px label.
    expect(sizeAt(12 + 90 + 6.6 * 16, { text: spent, other: "$20.00" })).toBeCloseTo(16);
  });

  it("is full size once even 12px won't fit them side by side", () => {
    expect(sizeAt(12 + 13.2 * 11, { text: spent, other: budget })).toBeCloseTo(19);
  });

  it("is full size when the labels alone don't fit side by side", () => {
    expect(sizeAt(250, { text: "$20.00", other: "$0.00", label: 90, otherLabel: 200 })).toBeCloseTo(19);
  });
});

describe("fitScaledCss", () => {
  it("is fitCss at the normal text size", () => {
    expect(fitScaledCss("$652.60", { max: 46 })).toBe(fitCss("$652.60", { max: 46 }));
  });

  // Seven characters at twice the size take 8.4em of the line, not 4.2.
  it("fits the text as it is drawn at a larger size", () => {
    expect(fitScaledCss("$652.60", { max: 46, scale: 2 })).toBe(
      "clamp(12px, calc((100cqw - 0px) / 8.40), 46px)"
    );
  });
});
