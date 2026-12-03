// How much bigger than its normal 16px the text around an element is drawn.
// Layouts that choose between "three across" and "one per row" from how long a
// figure is need it: the same figure is twice as wide at twice the text size.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { useRef } from "react";

import { useTextScale } from "@/hooks/useTextScale";

function Probe() {
  const ref = useRef(null);
  const scale = useTextScale(ref);
  return (
    <div ref={ref} data-testid="probe">
      {scale}
    </div>
  );
}

describe("useTextScale", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is 1 at the normal size", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "16px" });
    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("1");
  });

  it("doubles when the text is drawn at twice the size", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "32px" });
    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("2");
  });

  it("stays 1 when the size can't be read", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "" });
    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("1");
  });
});
