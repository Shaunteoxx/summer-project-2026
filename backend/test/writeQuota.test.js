// ADR 0044: every account has a ceiling on stored rows (transactions plus
// transfers) and, for real accounts, on rows created per local day. Past either
// the API answers 429; editing and deleting are never blocked.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongo;
let server;
let base;
let User;
let Transaction;
let Transfer;
let signToken;
let refuseCreate;

const call = async (path, token, method = "GET", body) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

let seq = 0;
const makeUser = (overrides = {}) => {
  seq += 1;
  return User.create({
    googleId: `google-q${seq}`,
    username: `quser${seq}`,
    email: `quser${seq}@example.com`,
    ...overrides,
  });
};

const todayYmd = () => new Date().toISOString().slice(0, 10);
const entry = (n = 1) => ({
  description: `Coffee ${n}`,
  amount: 3.5,
  type: "expense",
  category: "F & B",
  date: todayYmd(),
});

/** `count` stored rows without going through the API, so setup isn't rate-limited. */
const fill = (userId, count, { recurring = false } = {}) =>
  Transaction.insertMany(
    Array.from({ length: count }, (_, i) => ({
      userId,
      description: `Filler ${i}`,
      amount: 1,
      type: "expense",
      category: "F & B",
      date: new Date(Date.UTC(2026, 0, 1)),
      month: 0,
      year: 2026,
      ...(recurring ? { recurringId: new mongoose.Types.ObjectId(), dueKey: `k${i}` } : {}),
    }))
  );

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("writequota"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  const { app } = await import("../index.js");
  ({ default: User } = await import("../models/User.js"));
  ({ default: Transaction } = await import("../models/Transaction.js"));
  ({ default: Transfer } = await import("../models/Transfer.js"));
  ({ signToken } = await import("../middleware/auth.js"));
  ({ refuseCreate } = await import("../lib/writeQuota.js"));
  await mongoose.connect(process.env.MONGO_URI);
  server = app.listen(0);
  await once(server, "listening");
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

describe("stored-entry cap", () => {
  it("refuses a demo's 301st entry with 429 and a plain message, but lets it edit and delete", async () => {
    const demo = await makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() + 3600e3) });
    await fill(demo._id, 300);
    const token = signToken(demo);

    const refused = await call("/api/transactions", token, "POST", entry());
    assert.equal(refused.status, 429);
    assert.match(refused.body.message, /300/);
    assert.equal(await Transaction.countDocuments({ userId: demo._id }), 300);

    const row = await Transaction.findOne({ userId: demo._id });
    const edited = await call(`/api/transactions/${row._id}`, token, "PATCH", { amount: 9 });
    assert.equal(edited.status, 200);
    const deleted = await call(`/api/transactions/${row._id}`, token, "DELETE");
    assert.equal(deleted.status, 200);

    // Room again after the delete.
    const again = await call("/api/transactions", token, "POST", entry());
    assert.equal(again.status, 201);
  });
});

describe("a real account's stored cap", () => {
  it("counts transactions and transfers together: 5,000 stored refuses a transaction and a transfer", async () => {
    const user = await makeUser({
      accounts: [
        { name: "DBS", color: "#7CB37C" },
        { name: "Trust", color: "#C26B6B" },
      ],
    });
    await fill(user._id, 4999);
    const [from, to] = user.accounts.map((a) => a._id);
    const token = signToken(user);

    // 4,999 transactions: room for exactly one more row of either kind.
    const transfer = await call("/api/transfers", token, "POST", {
      from,
      to,
      amount: 10,
      date: todayYmd(),
    });
    assert.equal(transfer.status, 201);

    const refusedTx = await call("/api/transactions", token, "POST", entry());
    assert.equal(refusedTx.status, 429);
    assert.match(refusedTx.body.message, /5,000/);

    const refusedTransfer = await call("/api/transfers", token, "POST", {
      from,
      to,
      amount: 10,
      date: todayYmd(),
    });
    assert.equal(refusedTransfer.status, 429);
    assert.equal(await Transfer.countDocuments({ userId: user._id }), 1);

    // Deleting makes room again.
    const row = await Transaction.findOne({ userId: user._id });
    assert.equal((await call(`/api/transactions/${row._id}`, token, "DELETE")).status, 200);
    assert.equal((await call("/api/transactions", token, "POST", entry())).status, 201);
  });

  it("never refuses recurring entries: a full account still gets its rent, and the rows count toward the cap", async () => {
    const user = await makeUser({
      recurring: [
        {
          description: "Rent",
          amount: 100,
          type: "expense",
          category: "Bills",
          frequency: "weekly",
          weekday: new Date().getUTCDay(),
          startKey: "2026-01-01",
          lastRunKey: new Date(Date.now() - 15 * 86400e3).toISOString().slice(0, 10),
        },
      ],
    });
    await fill(user._id, 5000);
    const token = signToken(user);

    const ledger = await call(`/api/transactions?start=2020-01-01&end=2099-12-31`, token);
    assert.equal(ledger.status, 200);
    const posted = await Transaction.countDocuments({ userId: user._id, description: "Rent" });
    assert.ok(posted >= 2, `expected the catch-up rows to post, got ${posted}`);

    // Counted: the account is now over the cap, so a hand-typed entry is refused.
    assert.equal((await call("/api/transactions", token, "POST", entry())).status, 429);
  });
});

describe("daily create cap", () => {
  it("refuses the 201st create of the day, and recurring rows don't use any of the 200", async () => {
    const user = await makeUser({
      timezone: "UTC",
      recurring: [
        {
          description: "Allowance",
          amount: 50,
          type: "income",
          category: "Allowance",
          frequency: "weekly",
          weekday: new Date().getUTCDay(),
          startKey: "2026-01-01",
          lastRunKey: new Date(Date.now() - 15 * 86400e3).toISOString().slice(0, 10),
        },
      ],
    });
    const token = signToken(user);
    await call(`/api/transactions?start=2020-01-01&end=2099-12-31`, token);
    assert.ok((await Transaction.countDocuments({ userId: user._id })) >= 2);

    for (let i = 1; i <= 200; i += 1) {
      const res = await call("/api/transactions", token, "POST", entry(i));
      assert.equal(res.status, 201, `create ${i}`);
    }
    const refused = await call("/api/transactions", token, "POST", entry(201));
    assert.equal(refused.status, 429);
    assert.match(refused.body.message, /200/);

    // Editing is untouched.
    const row = await Transaction.findOne({ userId: user._id, description: "Coffee 1" });
    assert.equal((await call(`/api/transactions/${row._id}`, token, "PATCH", { amount: 4 })).status, 200);
  });

  it("resets at the user's local midnight, not UTC midnight", async () => {
    // 2026-12-07 15:30 UTC is 2026-12-08 04:30 in Auckland (NZDT, +13).
    const auckland = await makeUser({ timezone: "Pacific/Auckland" });
    const utc = await makeUser({ timezone: "UTC" });
    const late = new Date("2026-12-07T15:30:00Z");
    const next = new Date("2026-12-07T10:59:00Z"); // 23:59 NZDT on the 7th

    for (let i = 0; i < 200; i += 1) assert.equal(await refuseCreate(auckland, 1, next), null);
    assert.match(await refuseCreate(auckland, 1, next), /200/);
    // Same Auckland user, 11 minutes later, past local midnight: a fresh day.
    assert.equal(await refuseCreate(auckland, 1, new Date("2026-12-07T11:10:00Z")), null);

    for (let i = 0; i < 200; i += 1) assert.equal(await refuseCreate(utc, 1, late), null);
    assert.match(await refuseCreate(utc, 1, late), /200/);
    assert.equal(await refuseCreate(utc, 1, new Date("2026-12-08T00:01:00Z")), null);
  });

  it("falls back to UTC for a user with no stored time zone", async () => {
    const user = await makeUser({ timezone: "" });
    for (let i = 0; i < 200; i += 1) {
      assert.equal(await refuseCreate(user, 1, new Date("2026-12-07T23:00:00Z")), null);
    }
    assert.match(await refuseCreate(user, 1, new Date("2026-12-07T23:59:00Z")), /200/);
    assert.equal(await refuseCreate(user, 1, new Date("2026-12-08T00:00:30Z")), null);
  });

  it("does not apply the daily cap to demos, only their 300 stored", async () => {
    const demo = await makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() + 3600e3) });
    for (let i = 0; i < 250; i += 1) assert.equal(await refuseCreate(demo, 1), null);
  });
});

describe("demo sample", () => {
  it("counts toward a demo's 300", async () => {
    const created = await call("/api/auth/demo", null, "POST");
    const token = created.body.token;
    const loaded = await call("/api/auth/demo/sample", token, "POST", { replace: true });
    assert.equal(loaded.status, 200);

    const demo = await User.findOne({ isDemo: true }).sort({ createdAt: -1 });
    const stored =
      (await Transaction.countDocuments({ userId: demo._id })) +
      (await Transfer.countDocuments({ userId: demo._id }));
    assert.ok(stored > 0 && stored < 300, `sample size ${stored} must leave room`);

    // Top it up to the cap with the API: 300 - sample more are allowed, then 429.
    await fill(demo._id, 300 - stored);
    const refused = await call("/api/transactions", token, "POST", entry());
    assert.equal(refused.status, 429);
  });
});
