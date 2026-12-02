// The demo seed keys its months and days by the UTC calendar, like the rest of
// the app, so it never dates a row after today (ticket 73). The clock is pinned
// and the process timezone set to Singapore, which is ahead of UTC.
import { after, before, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongo;
let User;
let Transaction;
let Transfer;
let seedHistoryFor;
const realTz = process.env.TZ;

const ymd = (d) => d.toISOString().slice(0, 10);
let seq = 0;

/** Seed three months, with transfers, at `iso`, as seen from a server in `tz`. */
const seedAt = async (iso, tz) => {
  process.env.TZ = tz;
  mock.timers.enable({ apis: ["Date"], now: Date.parse(iso) });
  try {
    seq += 1;
    const user = await User.create({
      googleId: `google-seed${seq}`,
      username: `seeduser${seq}`,
      email: `seeduser${seq}@example.com`,
    });
    await seedHistoryFor(user, { months: 3, withAccounts: true });
    const txns = await Transaction.find({ userId: user._id });
    const transfers = await Transfer.find({ userId: user._id });
    return { txns, transfers };
  } finally {
    mock.timers.reset();
    if (realTz === undefined) delete process.env.TZ;
    else process.env.TZ = realTz;
  }
};

const monthsOf = (rows) => [...new Set(rows.map((r) => ymd(r.date).slice(0, 7)))].sort();
const latest = (rows) => rows.map((r) => ymd(r.date)).sort().at(-1);

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("demoseed"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  ({ default: User } = await import("../models/User.js"));
  ({ default: Transaction } = await import("../models/Transaction.js"));
  ({ default: Transfer } = await import("../models/Transfer.js"));
  ({ seedHistoryFor } = await import("../lib/demoSeed.js"));
  await mongoose.connect(process.env.MONGO_URI);
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  await Promise.all([Transaction.deleteMany({}), Transfer.deleteMany({})]);
});

describe("demo seed dates", () => {
  it("dates nothing after today in Singapore at 00:30 on the 1st (still the 31st in UTC)", async () => {
    // 2026-03-01 00:30 in Singapore is 2026-02-28 16:30 UTC.
    const { txns, transfers } = await seedAt("2026-02-28T16:30:00.000Z", "Asia/Singapore");
    assert.deepEqual(monthsOf(txns), ["2025-12", "2026-01", "2026-02"]);
    assert.ok(latest(txns) <= "2026-02-28", `latest transaction ${latest(txns)}`);
    assert.ok(latest(transfers) <= "2026-02-28", `latest transfer ${latest(transfers)}`);
  });

  it("dates the current month's transfer the 1st when today is the 1st in UTC", async () => {
    const { txns, transfers } = await seedAt("2026-03-01T09:00:00.000Z", "UTC");
    assert.deepEqual(monthsOf(txns), ["2026-01", "2026-02", "2026-03"]);
    assert.deepEqual(transfers.map((t) => ymd(t.date)).sort(), [
      "2026-01-02",
      "2026-02-02",
      "2026-03-01",
    ]);
    assert.ok(latest(txns) <= "2026-03-01");
  });

  it("stays on the UTC calendar across a year boundary, east of UTC", async () => {
    // 2027-01-01 00:30 in Singapore is still 2026-12-31 in UTC.
    const { txns, transfers } = await seedAt("2026-12-31T16:30:00.000Z", "Asia/Singapore");
    assert.deepEqual(monthsOf(txns), ["2026-10", "2026-11", "2026-12"]);
    assert.equal(latest(txns) <= "2026-12-31", true);
    assert.equal(latest(transfers) <= "2026-12-31", true);
  });

  it("starts the window in the new year once UTC has turned over", async () => {
    const { txns, transfers } = await seedAt("2027-01-01T00:10:00.000Z", "America/New_York");
    assert.deepEqual(monthsOf(txns), ["2026-11", "2026-12", "2027-01"]);
    assert.equal(latest(transfers), "2027-01-01");
  });

  it("keeps past months' transfers on the 2nd", async () => {
    const { transfers } = await seedAt("2026-06-15T12:00:00.000Z", "UTC");
    assert.deepEqual(transfers.map((t) => ymd(t.date)).sort(), [
      "2026-04-02",
      "2026-05-02",
      "2026-06-02",
    ]);
  });
});
