// The type filter's segments at large text (ticket 122, ADR 0041): each grows
// from 44px and wraps its label, so the pill, which fills the control, always
// covers a whole segment.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import LedgerFilters from "@/components/LedgerFilters";

describe("LedgerFilters type filter", () => {
  it("draws each segment growable, with a two-line label", () => {
    render(
      <LedgerFilters query="" onQuery={() => {}} showAccounts={false} filter="expense" onFilter={() => {}} />
    );
    for (const name of ["All", "Expenses", "Income"]) {
      const segment = screen.getByRole("button", { name });
      expect(segment.className).toMatch(/\bmin-h-11\b/);
      expect(segment.className).not.toMatch(/(^|\s)h-11\b/);
      expect(screen.getByText(name)).toHaveClass("line-clamp-2");
    }
  });
});
