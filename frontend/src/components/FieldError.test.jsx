// Ticket 75: a two-line error's icon sits level with the first line, not
// between the lines. jsdom has no layout, so this pins the classes that do it;
// the alignment is measured in the real app, light and dark.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import FieldError from "@/components/FieldError";

describe("FieldError", () => {
  it("top-aligns its icon with the first line of the message", () => {
    render(<FieldError id="e">Choose today or an earlier date.</FieldError>);

    const error = screen.getByRole("alert");
    expect(error).toHaveClass("items-start");
    expect(error).not.toHaveClass("items-center");
    // A line is 16px tall and the icon 14px, so one pixel centres it on line one.
    expect(error).toHaveClass("leading-4");
    const icon = error.querySelector("svg");
    expect(icon).toHaveClass("mt-px", "shrink-0");
  });
});
