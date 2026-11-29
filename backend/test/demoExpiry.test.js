// A demo sandbox lives 24 hours: after that its token is dead, swept or not.
import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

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

let seq = 0;
const makeUser = (overrides = {}) => {
  seq += 1;
  return User.create({
    googleId: `google-d${seq}`,
    username: `duser${seq}`,
    email: `duser${seq}@example.com`,
    ...overrides,
  });
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    DEMO_MAX_LIVE: "2",
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("demoexpiry"),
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

describe("an expired demo", () => {
  it("is signed out by /me and /refresh even when no sweep has run", async () => {
    const demo = await makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() - 1000) });
    const t = signToken(demo);
    assert.equal((await call("/api/auth/me", t)).status, 401);
    assert.equal((await call("/api/auth/refresh", t, "POST")).status, 401);
  });

  it("keeps working while its sandbox is live", async () => {
    const demo = await makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() + 3600e3) });
    assert.equal((await call("/api/auth/me", signToken(demo))).status, 200);
  });

  it("leaves the shared demo (no expiry) alone", async () => {
    const demo = await makeUser({ isDemo: true, demoExpiresAt: null });
    assert.equal((await call("/api/auth/me", signToken(demo))).status, 200);
  });
});

describe("an expired demo the sweep failed to remove", () => {
  it("keeps the expiry answer when a new demo fills the pool", async () => {
    await User.deleteMany({});
    const demoExpiringIn = (ms) =>
      makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() + ms) });
    const expired = await demoExpiringIn(-1000);
    const older = await demoExpiringIn(3600e3);
    const newer = await demoExpiringIn(7200e3);

    // The sweep runs first, so the one failure lands on it.
    const sweep = mock.method(Transaction, "deleteMany", () =>
      Promise.reject(new Error("sweep down")), { times: 1 });
    const logged = mock.method(console, "error", () => {});
    const started = await call("/api/auth/demo", null, "POST");
    assert.equal(sweep.mock.callCount(), 1);
    assert.equal(logged.mock.calls[0].arguments[0], "Demo sweep failed");
    mock.restoreAll();
    assert.equal(started.status, 200);

    const gone = await call("/api/auth/me", signToken(expired));
    assert.equal(gone.status, 401);
    assert.equal(gone.body.message, "Demo expired, please start a new one");
    assert.equal(gone.body.reason, undefined);

    // The cap of 2 still keeps the newest live sandboxes.
    const full = await call("/api/auth/me", signToken(older));
    assert.deepEqual([full.status, full.body.reason], [401, "demo-full"]);
    assert.equal((await call("/api/auth/me", signToken(newer))).status, 200);
    assert.equal((await call("/api/auth/me", started.body.token)).status, 200);
  });
});
