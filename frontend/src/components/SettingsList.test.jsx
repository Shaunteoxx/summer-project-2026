// ADR 0035 on a settings row: the title and meta wrap to two lines instead of
// being cut, and a value (an amount, a count) is never squeezed. jsdom has no
// layout, so the pixel proof lives in the real-app check; these pin the
// structure that proof depends on.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Wallet } from "lucide-react";

import { Row, RowValue } from "@/components/SettingsList";

describe("Row", () => {
  it("wraps a long title to two lines instead of cutting it", () => {
    render(<Row icon={Wallet} title="Savings Target" meta="m" />);
    const title = screen.getByText("Savings Target");
    expect(title.className).toMatch(/line-clamp-2/);
    expect(title.className).not.toMatch(/\btruncate\b/);
  });

  it("wraps the meta line to two lines instead of cutting it", () => {
    render(<Row icon={Wallet} title="Budget Period" meta="Ended — start the next one" />);
    const meta = screen.getByText("Ended — start the next one");
    expect(meta.className).toMatch(/line-clamp-2/);
    expect(meta.className).not.toMatch(/\btruncate\b/);
  });

  it("breaks an unbreakable word rather than pushing past the card", () => {
    render(<Row icon={Wallet} title={"x".repeat(60)} meta={"y".repeat(60)} />);
    expect(screen.getByText("x".repeat(60)).className).toMatch(/break-words/);
    expect(screen.getByText("y".repeat(60)).className).toMatch(/break-words/);
  });
});

describe("RowValue", () => {
  it("never shrinks", () => {
    render(<RowValue>$1,000,000,000.00</RowValue>);
    expect(screen.getByText("$1,000,000,000.00").className).toMatch(/shrink-0/);
  });
});

describe("Row, when its value won't fit beside the title (ADR 0035, ticket 42)", () => {
  it("lets the value drop to its own line instead of starving the title", () => {
    const { container } = render(
      <Row icon={Wallet} title="Appearance" value={<span>control</span>} onClick={() => {}} />
    );
    expect(container.firstChild.className).toMatch(/flex-wrap/);
    const title = screen.getByText("Appearance");
    // The title keeps a floor, so "Appearance" is never broken mid-word.
    expect(title.parentElement.className).toMatch(/min-w-\[5rem\]/);
    expect(screen.getByText("control").parentElement.className).toMatch(/ml-auto/);
  });
});
