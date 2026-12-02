// ADR 0035 on a settings row: the title and meta wrap to two lines instead of
// being cut, and a value (an amount, a count) is never squeezed. jsdom has no
// layout, so the pixel proof lives in the real-app check; these pin the
// structure that proof depends on.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Wallet } from "lucide-react";

// jsdom drops a font-size it can't parse (cqw), so the sizing is pinned
// through what is asked of fitCss and the value it hands back.
const fitCss = vi.fn(() => "13px");
vi.mock("@/lib/fit", async (importOriginal) => ({
  ...(await importOriginal()),
  fitCss: (...args) => fitCss(...args),
}));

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
    expect(title.parentElement).toHaveStyle({ minWidth: "80px" });
    expect(screen.getByText("control").parentElement.className).toMatch(/ml-auto/);
  });
});

describe("an amount in a Row steps down before it takes its own line (ADR 0035, ticket 86)", () => {
  it("sizes the amount to what the title leaves, down to 12px", () => {
    render(
      <Row
        icon={Wallet}
        title="Savings Target"
        value={<RowValue strong amount>$1,000,000,000.00</RowValue>}
        onClick={() => {}}
      />
    );
    // Up to 14px, after the icon, the gaps, the chevron and the title's floor.
    expect(fitCss).toHaveBeenCalledWith("$1,000,000,000.00", {
      max: 14,
      reserve: "(86px + var(--row-floor, 80px))",
    });
    expect(screen.getByText("$1,000,000,000.00")).toHaveStyle({ fontSize: "13px" });
  });

  it("gives a long meta line a wider title floor, so it can read in two lines", () => {
    const meta = "21 Nov 2026 – 18 Feb 2027 · reserved";
    const { container } = render(
      <Row icon={Wallet} title="Savings Target" meta={meta} value={<RowValue amount>$5.00</RowValue>} />
    );
    expect(screen.getByText(meta).parentElement).toHaveStyle({ minWidth: "119px" });
    expect(container.firstChild.getAttribute("style")).toMatch(/--row-floor:\s*119px/);
  });

  it("keeps the floor at 80px for a short one", () => {
    const { container } = render(<Row icon={Wallet} title="Savings Target" meta="December · reserved" />);
    expect(container.firstChild.getAttribute("style")).toMatch(/--row-floor:\s*80px/);
  });

  it("makes the row the thing the amount is measured against", () => {
    const { container } = render(
      <Row icon={Wallet} title="Savings Target" value={<RowValue amount>$5.00</RowValue>} />
    );
    expect(container.firstChild.getAttribute("style")).toMatch(/container-type:\s*inline-size/);
  });

  it("leaves a count at its own size", () => {
    render(<Row icon={Wallet} title="Bank Accounts" value={<RowValue>3</RowValue>} />);
    expect(screen.getByText("3").getAttribute("style")).toBeNull();
  });
});
