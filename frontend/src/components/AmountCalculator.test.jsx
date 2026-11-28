// The keypad is where an amount is typed. ADR 0010: thousands are grouped as
// you type, and what is handed back is the plain number.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import AmountCalculator from "@/components/AmountCalculator";

const open = (initialValue = "") => {
  const onApply = vi.fn();
  const { container } = render(
    <AmountCalculator initialValue={initialValue} onApply={onApply} onCancel={vi.fn()} />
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

// jsdom has no layout, so what's pinned is what the sizing depends on: the
// result line is told how long it is and may break rather than run off the
// sheet. Whether it fits at 320px is checked in a real browser.
describe("a result far over the cap", () => {
  const huge = [..."999999999999*999999999999"];
  const shown = "−$999,999,999,998,000,000,000,000.00";

  it("is sized for its width and may break onto another line", () => {
    const { press } = open();

    press(...huge);

    const result = screen.getByRole("status");
    expect(result).toHaveTextContent(shown);
    // 36 characters, with each comma or point counting as half.
    expect(result.style.getPropertyValue("--result-chars")).toBe("32");
    expect(result).toHaveClass("break-all");
  });

  it("still can't be used", () => {
    const { press, onApply } = open();

    press(...huge, "Enter");

    expect(screen.getByRole("alert")).toHaveTextContent("Keep it under $1,000,000,000.");
    expect(screen.getByRole("button", { name: "Use Amount" })).toBeDisabled();
    expect(onApply).not.toHaveBeenCalled();
  });
});
