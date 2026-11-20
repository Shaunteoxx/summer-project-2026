// New user vs empty this period (GLOSSARY.md, ADR 0002), as the API reports it.
//
// Home used to guess "new" from the current budget period alone, so on the
// first day of any period with nothing logged yet it greeted someone with
// months of history as new. The API now says which it is: `newUser` is
// lifetime (never logged an income or expense entry), and `emptyThisPeriod`
// is a returning user whose current budget period has no entries yet.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

const SECRET = "test-jwt-secret-at-least-32-characters-long";

let mongo;
let server;
let base;
let User;
let BudgetPeriod;
let BudgetTerm;
let Transaction;
let Transfer;
let signToken;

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

let userSeq = 0;
const makeUser = (overrides = {}) => {
  userSeq += 1;
  return User.create({
    googleId: `google-n${userSeq}`,
    username: `nuser${userSeq}`,
    email: `nuser${userSeq}@example.com`,
    ...overrides,
  });
};

// The API clamps `today` to the server's clock, so tests anchor on the real
// date rather than a fixed one. The browser tests pin the calendar edges.
const todayYmd = () => new Date().toISOString().slice(0, 10);
const shift = (days) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const monthStart = (back = 0) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1))
    .toISOString()
    .slice(0, 10);
};

const addTxn = (userId, ymd, type, amount) => {
  const date = new Date(`${ymd}T00:00:00.000Z`);
  return Transaction.create({
    userId,
    description: `${type} ${ymd}`,
    amount,
    type,
    category: type === "income" ? "Allowance" : "F & B",
    date,
    month: date.getUTCMonth(),
    year: date.getUTCFullYear(),
  });
};

const home = async (token) => {
  const res = await call(`/api/auth/home?today=${todayYmd()}`, token);
  assert.equal(res.status, 200);
  return res.body;
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("newusertest"),
    JWT_SECRET: SECRET,
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });

  const { app } = await import("../index.js");
  ({ default: User } = await import("../models/User.js"));
  ({ default: BudgetPeriod } = await import("../models/BudgetPeriod.js"));
  ({ default: BudgetTerm } = await import("../models/BudgetTerm.js"));
  ({ default: Transaction } = await import("../models/Transaction.js"));
  ({ default: Transfer } = await import("../models/Transfer.js"));
  ({ signToken } = await import("../middleware/auth.js"));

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

beforeEach(async () => {
  await Promise.all([
    BudgetPeriod.deleteMany({}),
    BudgetTerm.deleteMany({}),
    Transaction.deleteMany({}),
    Transfer.deleteMany({}),
  ]);
});

describe("home: a new user", () => {
  it("is someone who has never logged an entry", async () => {
    const body = await home(signToken(await makeUser()));
    assert.equal(body.newUser, true);
    // There's nothing to be back for, so the period isn't "empty" either.
    assert.equal(body.emptyThisPeriod, false);
  });

  it("stays new with accounts and a transfer, which aren't entries", async () => {
    const token = signToken(await makeUser());
    const a = await call("/api/auth/accounts", token, "POST", { name: "Bank", color: "#3b82f6" });
    const b = await call("/api/auth/accounts", token, "POST", { name: "Cash", color: "#22c55e" });
    const moved = await call("/api/transfers", token, "POST", {
      from: a.body.id,
      to: b.body.id,
      amount: 50,
      date: todayYmd(),
    });
    assert.equal(moved.status, 201, JSON.stringify(moved.body));

    const body = await home(token);
    assert.equal(body.newUser, true);
    assert.equal(body.emptyThisPeriod, false);
  });

  it("stays new in days mode with no period started", async () => {
    const body = await home(signToken(await makeUser({ budgetMode: "days" })));
    assert.equal(body.period, null);
    assert.equal(body.newUser, true);
    assert.equal(body.emptyThisPeriod, false);
  });
});

describe("home: a returning user whose period has no entries yet", () => {
  it("month mode: entries last month and none this month", async () => {
    const user = await makeUser();
    await addTxn(user._id, monthStart(1), "income", 900);
    await addTxn(user._id, monthStart(1), "expense", 12);

    const body = await home(signToken(user));
    assert.equal(body.newUser, false);
    assert.equal(body.emptyThisPeriod, true);
    assert.equal(body.periodIncome, 0);
    assert.equal(body.periodExpenses, 0);
  });

  it("days mode: a period that starts today, after earlier entries", async () => {
    const user = await makeUser({ budgetMode: "days" });
    await BudgetPeriod.create({ userId: user._id, start: todayYmd(), end: shift(13), length: 14 });
    await addTxn(user._id, shift(-3), "expense", 20);

    const body = await home(signToken(user));
    assert.equal(body.period.start, todayYmd());
    assert.equal(body.newUser, false);
    assert.equal(body.emptyThisPeriod, true);
  });

  it("term mode: a new cycle, with the lump sum logged in the one before", async () => {
    const user = await makeUser();
    const token = signToken(user);
    const created = await call("/api/period/term", token, "POST", { start: monthStart(1), months: 6 });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    await addTxn(user._id, monthStart(1), "income", 6000);

    const body = await home(token);
    assert.equal(body.period.cycle, 2);
    assert.equal(body.newUser, false);
    assert.equal(body.emptyThisPeriod, true);
    // Still a funded budget: empty this period is not "no money".
    assert.ok(body.periodFunding > 0);
  });
});

describe("home: neither", () => {
  it("a user with an entry in the current period", async () => {
    const user = await makeUser();
    await addTxn(user._id, todayYmd(), "expense", 4.5);

    const body = await home(signToken(user));
    assert.equal(body.newUser, false);
    assert.equal(body.emptyThisPeriod, false);
  });

  it("a returning user with no period running has no period to be empty", async () => {
    const user = await makeUser({ budgetMode: "days" });
    await BudgetPeriod.create({ userId: user._id, start: shift(-20), end: shift(-6), length: 15 });
    await addTxn(user._id, shift(-10), "expense", 20);

    const body = await home(signToken(user));
    assert.equal(body.status, "lapsed");
    assert.equal(body.newUser, false);
    assert.equal(body.emptyThisPeriod, false);
  });
});

// Every screen can read it off the profile, so the next page that needs to
// tell the two apart doesn't have to ask Home.
describe("me: new user", () => {
  it("is reported on the profile, and goes once an entry exists", async () => {
    const user = await makeUser();
    const token = signToken(user);
    assert.equal((await call("/api/auth/me", token)).body.newUser, true);

    await addTxn(user._id, monthStart(2), "income", 100);
    assert.equal((await call("/api/auth/me", token)).body.newUser, false);
  });
});
