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
    // A line stays the 18px it was (1.5 × 12px), so no form's error changes height;
    // the icon is 14px, so two pixels centre it on line one.
    expect(error).toHaveClass("leading-[18px]");
    const icon = error.querySelector("svg");
    expect(icon).toHaveClass("mt-0.5", "shrink-0");
  });
});
