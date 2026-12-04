// A transfer row says what it is in a line short enough for a 375px phone
// (ADR 0033).
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import TransferRow from "@/components/TransferRow";

describe("transfer row", () => {
  it("says a transfer is not spending", () => {
    render(
      <ul>
        <TransferRow
          transfer={{ id: "t1", amount: 400 }}
          from={{ name: "DBS" }}
          to={{ name: "Trust" }}
          onDelete={vi.fn()}
        />
      </ul>
    );
    expect(screen.getByText("Transfer · not spending")).toBeInTheDocument();
  });

  // jsdom has no layout, so this pins what lets a long source name push the
  // destination to a second line instead of out of the row.
  it("wraps a long source name rather than cutting off the destination", () => {
    render(
      <ul>
        <TransferRow
          transfer={{ id: "t1", amount: 400 }}
          from={{ name: "Bartholomew Joint Saving" }}
          to={{ name: "Trust" }}
          onDelete={vi.fn()}
        />
      </ul>
    );
    const title = screen.getByText("Bartholomew Joint Saving").closest("p");
    expect(title).toHaveTextContent("Bartholomew Joint SavingTrust");
    expect(title).toHaveClass("flex-wrap");
    expect(title).not.toHaveClass("truncate");
  });

  // Ticket 93 (ADR 0035): the names keep their room and the amount gives way,
  // whole, to its own line. The measured widths are in the ticket's report.
  const renderBig = (from, to) =>
    render(
      <ul>
        <TransferRow
          transfer={{ _id: "t1", amount: 1e9 }}
          from={{ name: from }}
          to={{ name: to }}
          onDelete={vi.fn()}
        />
      </ul>
    );

  it("lets a huge amount drop to its own line, whole, at the right", () => {
    renderBig("Bartholomew Joint Saving", "Trust");
    const amount = screen.getByText("$1,000,000,000.00");
    expect(amount.parentElement).toHaveClass("flex-wrap");
    expect(amount).toHaveClass("ml-auto");
    expect(amount).not.toHaveClass("truncate");
  });

  // A 24-character name (the longest an account can have) needs this much
  // room to stay within two lines.
  it.each([
    ["a long source", "Bartholomew Joint Saving", "Trust", "7rem"],
    ["a long destination", "DBS", "Bartholomew Joint Saving", "7rem"],
    ["two short names", "DBS", "Trust", "5rem"],
    ["a long name of wide letters", "WWWWWWWWWWWWWWWWWWWWWWWW", "DBS", "11rem"],
  ])("keeps room for %s before the amount moves", (_, from, to, room) => {
    renderBig(from, to);
    const title = screen.getByText(from).closest("p");
    expect(title).toHaveTextContent(`${from}${to}`);
    expect(title.parentElement).toHaveStyle({ minWidth: room });
  });

  // So the arrow always starts the destination's line, never ends one or
  // stands alone.
  it("keeps the arrow with the destination", () => {
    renderBig("Bartholomew Joint Saving", "Trust");
    const group = screen.getByText("Trust").closest("span");
    const arrowed = group.parentElement;
    expect(arrowed.querySelector("svg")).not.toBeNull();
    expect(arrowed).not.toHaveTextContent("Bartholomew");
  });
});
