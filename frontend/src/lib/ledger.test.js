import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ledgerView } from "@/lib/ledger";

const txn = (date) => ({
  _id: date,
  type: "expense",
  amount: 5,
  description: "x",
  category: "Food",
  date,
});

const labelsFor = (dates) =>
  ledgerView({
    transactions: dates.map(txn),
    transfers: [],
    filter: "all",
    accountFilter: "",
    query: "",
    getAccount: () => null,
  }).days.map((d) => d.label);

describe("ledger day labels", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-10T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("an entry from last year is headed with its year; this year's keep the short form", () => {
    expect(labelsFor(["2026-01-02T00:00:00.000Z", "2025-12-31T00:00:00.000Z"])).toEqual([
      "2 Jan",
      "31 Dec 2025",
    ]);
  });

  it("the year boundary is UTC: Jan 1 and Dec 31 midnight land on their own years", () => {
    expect(labelsFor(["2026-01-01T00:00:00.000Z", "2025-12-31T00:00:00.000Z"])).toEqual([
      "1 Jan",
      "31 Dec 2025",
    ]);
  });

  it("today and yesterday keep their words", () => {
    expect(labelsFor(["2026-03-10T00:00:00.000Z", "2026-03-09T00:00:00.000Z"])).toEqual([
      "Today · 10 Mar",
      "Yesterday · 9 Mar",
    ]);
  });

  it("across New Year, yesterday is still labelled Yesterday with the year of that day", () => {
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    expect(labelsFor(["2025-12-31T00:00:00.000Z"])).toEqual(["Yesterday · 31 Dec 2025"]);
  });

  it("a future year is headed with its year too", () => {
    expect(labelsFor(["2027-01-05T00:00:00.000Z"])).toEqual(["5 Jan 2027"]);
  });
});
