// The monthly summary's saved and spent percentages (blackbox finding #6):
// rounding each one separately gave 13% + 88% for $800 in and $700 out. Spent
// is rounded and saved is whatever is left of 100, so the pair always sums.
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
let Transaction;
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
const makeToken = async () => {
  userSeq += 1;
  const user = await User.create({
    googleId: `google-s${userSeq}`,
    username: `suser${userSeq}`,
    email: `suser${userSeq}@example.com`,
  });
  return signToken(user);
};

const add = (token, type, amount, date = "2026-03-10") =>
  call("/api/transactions", token, "POST", {
    description: "Test",
    amount,
    type,
    category: type === "income" ? "Allowance" : "F & B",
    date,
  });

/** The only month a fresh user has data in. */
const onlyMonth = async (token) => {
  const { status, body } = await call("/api/summary/all", token);
  assert.equal(status, 200);
  assert.equal(body.length, 1);
  return body[0];
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("summarytest"),
    JWT_SECRET: SECRET,
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });

  const { app } = await import("../index.js");
  ({ default: User } = await import("../models/User.js"));
  ({ default: Transaction } = await import("../models/Transaction.js"));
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
  await Transaction.deleteMany({});
});

describe("monthly summary percentages", () => {
  it("$800 in and $700 out is 12% saved and 88% spent, not 13 + 88", async () => {
    const token = await makeToken();
    assert.equal((await add(token, "income", 800)).status, 201);
    assert.equal((await add(token, "expense", 700)).status, 201);
    const row = await onlyMonth(token);
    assert.equal(row.percentageSpent, 88);
    assert.equal(row.percentageSaved, 12);
  });

  it("a month with no income is 0% and 0%", async () => {
    const token = await makeToken();
    await add(token, "expense", 40);
    const row = await onlyMonth(token);
    assert.equal(row.totalIncome, 0);
    assert.equal(row.percentageSpent, 0);
    assert.equal(row.percentageSaved, 0);
    assert.ok(!Object.is(row.percentageSpent, -0));
    assert.ok(!Object.is(row.percentageSaved, -0));
  });

  it("spending more than the income is over 100% spent and a negative saving that still sums to 100", async () => {
    const token = await makeToken();
    await add(token, "income", 100);
    await add(token, "expense", 150);
    const row = await onlyMonth(token);
    assert.equal(row.percentageSpent, 150);
    assert.equal(row.percentageSaved, -50);
    assert.equal(row.percentageSaved + row.percentageSpent, 100);
  });

  it("spending nothing is 100% saved and spending everything is 0% saved, never -0", async () => {
    const none = await makeToken();
    await add(none, "income", 100);
    const a = await onlyMonth(none);
    assert.equal(a.percentageSpent, 0);
    assert.equal(a.percentageSaved, 100);
    assert.ok(!Object.is(a.percentageSpent, -0));

    const all = await makeToken();
    await add(all, "income", 100);
    await add(all, "expense", 100);
    const b = await onlyMonth(all);
    assert.equal(b.percentageSpent, 100);
    assert.equal(b.percentageSaved, 0);
    assert.ok(!Object.is(b.percentageSaved, -0));
  });

  it("a tiny expense that rounds to 0% does not leave -0 behind", async () => {
    const token = await makeToken();
    await add(token, "income", 1000);
    await add(token, "expense", 1);
    const row = await onlyMonth(token);
    assert.equal(row.percentageSpent, 0);
    assert.equal(row.percentageSaved, 100);
    assert.ok(!Object.is(row.percentageSpent, -0));
  });
});
