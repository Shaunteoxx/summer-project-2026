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
    const title = screen.getByText("Bartholomew Joint SavingTrust");
    expect(title).toHaveClass("flex-wrap");
    expect(title).not.toHaveClass("truncate");
  });
});
