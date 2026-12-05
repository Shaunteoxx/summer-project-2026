// The keypad is where an amount is typed. ADR 0010: thousands are grouped as
// you type, and what is handed back is the plain number.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import AmountCalculator from "@/components/AmountCalculator";
import * as fit from "@/lib/fit";

// jsdom has no layout and drops clamp()/cqw sizes, so what's pinned is what
// the result's size is asked for. The real app shows it fitting.
vi.mock("@/lib/fit", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, fitBesideCss: vi.fn(real.fitBesideCss) };
});
let mockScale = 1;
vi.mock("@/hooks/useTextScale", () => ({ useTextScale: () => mockScale }));

const open = (initialValue = "") => {
  const onApply = vi.fn();
  const { container } = render(
    <AmountCalculator initialValue={initialValue} onApply={onApply} />
  );
  const press = (...keys) =>
    keys.forEach((key) => fireEvent.keyDown(container.firstChild, { key }));
  const expression = () => container.querySelector("[aria-hidden='true']").textContent;
  return { press, expression, onApply };
};

describe("typing an amount on the keypad", () => {
  it("groups thousands as each digit goes in and comes out", () => {
    const { press, expression } = open();
    const seen = [];
    for (const key of ["1", "0", "0", "0", "0", "Backspace", "Backspace"]) {
      press(key);
      seen.push(expression());
    }

    expect(seen).toEqual(["1", "10", "100", "1,000", "10,000", "1,000", "100"]);
  });

  it("leaves the decimals as typed", () => {
    const { press, expression } = open();

    press("1", "0", "0", "0", ".");
    expect(expression()).toBe("1,000.");
    press("0", "5");
    expect(expression()).toBe("1,000.05");
  });

  it("groups every entry of a sum, and a result below zero", () => {
    const { press, expression } = open();

    press("1", "0", "0", "0", "-", "2", "5", "0", "0");
    expect(expression()).toBe("1,000 − 2,500");
    press("=");
    expect(expression()).toBe("-1,500");
  });

  it("hands back the plain number", () => {
    const { press, onApply } = open();

    press("1", "0", "0", "0", ".", "5");
    fireEvent.click(screen.getByRole("button", { name: "Use $1,000.50" }));

    expect(onApply).toHaveBeenCalledWith(1000.5);
  });

  it("carries on from a saved amount in the thousands", () => {
    const { press, expression } = open("1000");

    expect(expression()).toBe("1,000");
    press("+", "1");
    expect(expression()).toBe("1,000 + 1");
  });
});

// ADR 0010: the app shows commas as separators, so a typed one is ignored.
describe("a comma typed on a hardware keyboard", () => {
  it("reads 1,000 as one thousand", () => {
    const { press, onApply } = open();

    press(..."1,000");
    fireEvent.click(screen.getByRole("button", { name: "Use $1,000.00" }));

    expect(onApply).toHaveBeenCalledWith(1000);
  });

  it("is ignored wherever it lands", () => {
    const { press, expression } = open();

    press(","); // before any digit
    expect(expression().trim()).toBe("");
    press(..."1,0,0,");
    expect(expression()).toBe("100");
  });

  it("leaves . as the decimal point", () => {
    const { press, onApply } = open();

    press(..."1,000.5");
    fireEvent.click(screen.getByRole("button", { name: "Use $1,000.50" }));

    expect(onApply).toHaveBeenCalledWith(1000.5);
  });
});

// ADR 0035 (ticket 106): the figure steps down, at whatever size the text is
// drawn, and is never broken inside the number.
describe("the result figure", () => {
  it.each([1, 2])("is sized for its line at text scale %i, never broken", (scale) => {
    mockScale = scale;
    open("123456");
    mockScale = 1;

    expect(fit.fitBesideCss).toHaveBeenLastCalledWith("−$123,456.00", {
      max: 32,
      reserve: 0,
      scale,
    });
    expect(screen.getByRole("status")).not.toHaveClass("break-all");
  });
});

// The Use button carries the figure too, so it steps down the same way.
describe("the Use button's label", () => {
  it("is sized as if it were as long as it is drawn", () => {
    mockScale = 2;
    open("1000000000");
    mockScale = 1;

    // "Use $1,000,000,000.00" is 21 characters, drawn twice the size.
    const label = screen.getByText("Use $1,000,000,000.00");
    expect(label.style.getPropertyValue("--label-chars")).toBe("42");
  });
});

describe("a result far over the cap", () => {
  const huge = [..."999999999999*999999999999"];
  const shown = "−$999,999,999,998,000,000,000,000.00";

  it("is sized for its width and may wrap once even 12px won't fit it", () => {
    const { press } = open();

    press(...huge);

    const result = screen.getByRole("status");
    expect(result).toHaveTextContent(shown);
    expect(fit.fitBesideCss).toHaveBeenLastCalledWith(shown, {
      max: 26,
      reserve: 0,
      scale: 1,
    });
    expect(result).toHaveClass("break-words");
  });

  it("still can't be used", () => {
    const { press, onApply } = open();

    press(...huge, "Enter");

    expect(screen.getByRole("alert")).toHaveTextContent("Keep it under $1,000,000,000.");
    expect(screen.getByRole("button", { name: "Use Amount" })).toBeDisabled();
    expect(onApply).not.toHaveBeenCalled();
  });
});

// The one solid button on the keypad (UI review #12).
describe("the Use button", () => {
  const use = () => screen.getByRole("button", { name: /^Use / });

  it("carries the live figure, and is off until there is one", () => {
    const { press } = open();
    expect(use()).toHaveAccessibleName("Use Amount");
    expect(use()).toBeDisabled();

    press("8");
    expect(use()).toHaveAccessibleName("Use $8.00");
    expect(use()).toBeEnabled();

    press("+", "4", ".", "5");
    expect(use()).toHaveAccessibleName("Use $12.50");
  });

  it("is off while the sum is waiting for its next figure", () => {
    const { press, onApply } = open();

    press("8", "+");

    expect(use()).toHaveAccessibleName("Use Amount");
    expect(use()).toBeDisabled();
    press("Enter");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("fills in the amount", () => {
    const { press, onApply } = open();

    press("8", "+", "4", ".", "5");
    fireEvent.click(use());

    expect(onApply).toHaveBeenCalledWith(12.5);
  });

  it("drops float dust", () => {
    const { press, onApply } = open();

    press(..."0.1+0.2");
    expect(use()).toHaveAccessibleName("Use $0.30");
    fireEvent.click(use());

    expect(onApply).toHaveBeenCalledWith(0.3);
  });

  it.each([
    ["a negative result", "5-8"],
    ["a division by zero", "5/0"],
    ["a lone zero", "0"],
  ])("is off for %s", (_, keys) => {
    const { press } = open();

    press(...keys);

    expect(use()).toHaveAccessibleName("Use Amount");
    expect(use()).toBeDisabled();
  });

  it("takes the largest amount, grouped", () => {
    const { press } = open();

    press(..."1000000000");

    expect(use()).toHaveAccessibleName("Use $1,000,000,000.00");
    expect(use()).toBeEnabled();
  });

  it("is the only action: the sheet's close button cancels", () => {
    open();

    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });
});

describe("the sum", () => {
  it("is shown under its result", () => {
    const { press } = open();

    press(..."8+4.5");

    const result = screen.getByRole("status");
    const sum = screen.getByText("8 + 4.5");
    expect(result.compareDocumentPosition(sum) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
