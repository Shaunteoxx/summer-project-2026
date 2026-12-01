// parseMonthYear's default: the month a request means when it names none.
// Rows are filed under their UTC date, so the default has to be the UTC month
// whatever timezone the server runs in. Otherwise, for the hours where the
// server's local month and the UTC month differ, the ledger opens on a month
// with nothing in it.
//
// Each case pins the clock and the server's timezone, so it means the same at
// any hour on any machine, and first checks the local clock really does read a
// different month; a case where both agree would prove nothing.
import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { parseMonthYear } from "../lib/validation.js";

const realTz = process.env.TZ;

/** Put the server's clock at `iso`, running in timezone `tz`. */
const serverAt = (iso, tz) => {
  process.env.TZ = tz;
  mock.timers.enable({ apis: ["Date"], now: Date.parse(iso) });
};

afterEach(() => {
  mock.timers.reset();
  if (realTz === undefined) delete process.env.TZ;
  else process.env.TZ = realTz;
});

describe("parseMonthYear: the month when none is named", () => {
  it("is still November at 00:30 on 1 December in Singapore", () => {
    serverAt("2026-11-30T16:30:00.000Z", "Asia/Singapore");
    assert.equal(new Date().getMonth(), 11, "precondition: the local clock reads December");

    assert.deepEqual(parseMonthYear({}), { month: 10, year: 2026 });
  });

  it("is already December at 23:30 on 30 November in Los Angeles", () => {
    serverAt("2026-12-01T07:30:00.000Z", "America/Los_Angeles");
    assert.equal(new Date().getMonth(), 10, "precondition: the local clock reads November");

    assert.deepEqual(parseMonthYear({}), { month: 11, year: 2026 });
  });

  it("is still last year at 00:30 on 1 January in Singapore", () => {
    serverAt("2026-12-31T16:30:00.000Z", "Asia/Singapore");
    assert.equal(new Date().getFullYear(), 2027, "precondition: the local clock reads 2027");

    assert.deepEqual(parseMonthYear({}), { month: 11, year: 2026 });
  });

  it("fills in the UTC year when only a month is named", () => {
    serverAt("2026-12-31T16:30:00.000Z", "Asia/Singapore");

    assert.deepEqual(parseMonthYear({ month: "3" }), { month: 3, year: 2026 });
  });
});
