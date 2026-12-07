// The glass pill's trip across. What jsdom can check is when it plays: only
// for a control that asked for glass, never on first paint, and afresh on
// every move after.
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";

import SegmentPill, { SEGMENT, SegmentLabel } from "@/components/SegmentPill";

const face = () => document.querySelector("span[aria-hidden] > span");
const pill = (index, glass = true) => <SegmentPill index={index} count={2} glass={glass} />;

describe("SegmentPill", () => {
  it("stays solid on first paint", () => {
    render(pill(1));
    expect(face().className).not.toMatch(/animate-segment/);
  });

  it("crosses as glass on each move, under a fresh name each time", () => {
    const { rerender } = render(pill(0));
    rerender(pill(1));
    expect(face()).toHaveClass("animate-segment-a");
    rerender(pill(0));
    expect(face()).toHaveClass("animate-segment-b");
    expect(face()).not.toHaveClass("animate-segment-a");
  });

  it("slides without glass for a control that didn't ask for it", () => {
    const { rerender } = render(pill(0, false));
    rerender(pill(1, false));
    expect(face().className).not.toMatch(/animate-segment|segment-glass/);
    expect(face()).toHaveClass("shadow-card");
  });

  it("draws nothing when no segment is selected", () => {
    render(pill(-1));
    expect(face()).toBeNull();
  });
});

// At 200% text a segment's label gets taller and wider than the room it was
// drawn for (ADR 0041, ticket 122). jsdom has no layout, so this pins the
// rules that make a segment grow instead of overflow; the real app shows them.
describe("a segment at large text", () => {
  it("grows from 44px instead of holding a fixed height", () => {
    expect(SEGMENT).toMatch(/\bmin-h-11\b/);
    expect(SEGMENT).not.toMatch(/(^|\s)h-/);
  });

  it("can shrink below its label, so equal columns stay equal under the pill", () => {
    expect(SEGMENT).toMatch(/\bmin-w-0\b/);
  });

  it("wraps its label to two lines, then ends in an ellipsis, even in one long word", () => {
    const { getByText } = render(<SegmentLabel>Expenses</SegmentLabel>);
    const label = getByText("Expenses");
    expect(label).toHaveClass("line-clamp-2");
    expect(label.className).toMatch(/overflow-wrap:anywhere|break-words/);
  });

  it("breaks a too-long word at a syllable where it can, like the category tiles", () => {
    const { getByText } = render(<SegmentLabel>Expenses</SegmentLabel>);
    expect(getByText("Expenses")).toHaveClass("hyphens-auto", "break-words");
  });

  it("is a control: its label can't be selected and a tap isn't delayed", () => {
    expect(SEGMENT).toMatch(/\bselect-none\b/);
    expect(SEGMENT).toMatch(/\btouch-manipulation\b/);
  });
});
