// A toast's message is sized in px, so it doesn't grow when the root text size
// does. Its chrome (padding, gaps, icon, close button) has to be in px too, or
// at 200% text the chrome doubles and leaves the message a sliver of the toast:
// the write-limit toast (ADR 0044) became a ten-line column at 320px wide.
// jsdom has no layout, so this pins the sizing classes, and the real app at
// 320px and 200% is where it was seen.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import ToastViewport from "@/components/ToastViewport";

const toast = { id: 1, variant: "error", message: "You've reached the limit of 5,000 stored entries." };

describe("a toast at large text", () => {
  it("sizes its padding, gap, icon and close button in px, not rem", () => {
    const { container } = render(<ToastViewport toasts={[toast]} onDismiss={vi.fn()} />);
    const card = screen.getByRole("status");
    const close = screen.getByRole("button", { name: "Dismiss notification" });
    const icon = container.querySelector("svg");

    const rem = /(^|\s)(-?m[yr]?|p|gap|h|w|min-h|min-w)-(\d+(\.\d+)?|px)(\s|$)/;
    for (const el of [card, close, icon]) expect(el.getAttribute("class")).not.toMatch(rem);
  });
});
