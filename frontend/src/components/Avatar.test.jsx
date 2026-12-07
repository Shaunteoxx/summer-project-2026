// The avatar every Friends row wears. Search now shows a monogram for every
// non-friend (ADR 0044), so the monogram has to survive real names.
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import Avatar from "@/components/Avatar";

describe("monogram", () => {
  it("takes the first whole character, not half of an emoji", () => {
    const { container } = render(<Avatar user={{ username: "🦊 Fox" }} />);
    expect(container).toHaveTextContent("🦊");
    expect(container.textContent).not.toMatch(/�/);
  });

  it("uppercases a plain initial", () => {
    const { container } = render(<Avatar user={{ username: "marcus" }} />);
    expect(container).toHaveTextContent("M");
  });
});

describe("a Google photo that no longer loads", () => {
  it("falls back to the monogram instead of an empty circle", () => {
    const { container } = render(
      <Avatar user={{ username: "weiling", profilePicture: "https://example.com/gone.jpg" }} />
    );
    fireEvent.error(screen.getByRole("img"));
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("W");
  });
});
