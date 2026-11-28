// Session/auth behaviour, exercised against the real Express app and a real
// (in-memory) MongoDB. These cover the parts that fail silently and badly:
// revoked tokens that keep working, and refresh renewing a session forever.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const DAY = 86400;
const SECRET = "test-jwt-secret-at-least-32-characters-long";
const nowSeconds = () => Math.floor(Date.now() / 1000);

let mongo;
let server;
let base;
let User;
let Transaction;
let signToken;

/** Sign a token the way the pre-upgrade build did: no `tv`, no `authAt`. */
const legacyToken = (user) =>
  jwt.sign({ id: user._id, username: user.username }, SECRET, {
    algorithm: "HS256",
    issuer: "broke-no-more-api",
    audience: "broke-no-more-web",
    expiresIn: "2h",
  });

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
    googleId: `google-${userSeq}`,
    username: `user${userSeq}`,
    email: `user${userSeq}@example.com`,
    ...overrides,
  });
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  // config/env.js validates at import time, so the environment must be set
  // before the app is loaded — hence the dynamic imports below.
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("authtest"),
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

describe("token issuance", () => {
  it("issues a 7-day token carrying the user's token version", async () => {
    const user = await makeUser();
    const claims = jwt.decode(signToken(user));
    assert.equal((claims.exp - claims.iat) / DAY, 7);
    assert.equal(claims.tv, 0);
    assert.ok(claims.authAt, "token records when the session began");
  });

  it("carries no username, which would go stale after a rename", async () => {
    const user = await makeUser();
    const claims = jwt.decode(signToken(user));
    assert.equal("username" in claims, false);
    assert.ok(claims.id, "still identifies the user by id");
  });

  it("accepts a valid token", async () => {
    const user = await makeUser();
    assert.equal((await call("/api/auth/me", signToken(user))).status, 200);
  });

  it("rejects a request with no token", async () => {
    assert.equal((await call("/api/auth/me")).status, 401);
  });

  it("rejects a token signed with the wrong secret", async () => {
    const user = await makeUser();
    const forged = jwt.sign({ id: user._id }, "not-the-real-secret-padding-xx", {
      algorithm: "HS256",
      issuer: "broke-no-more-api",
      audience: "broke-no-more-web",
      expiresIn: "7d",
    });
    assert.equal((await call("/api/auth/me", forged)).status, 401);
  });
});

describe("refresh", () => {
  it("returns a working replacement token", async () => {
    const user = await makeUser();
    const { status, body } = await call("/api/auth/refresh", signToken(user), "POST");
    assert.equal(status, 200);
    assert.equal((await call("/api/auth/me", body.token)).status, 200);
  });

  it("carries the original sign-in time forward, so the ceiling can't be reset", async () => {
    const user = await makeUser();
    const original = signToken(user);
    const { body } = await call("/api/auth/refresh", original, "POST");
    assert.equal(jwt.decode(body.token).authAt, jwt.decode(original).authAt);
  });
});

describe("session ceiling", () => {
  it("refreshes a session that is still under 30 days old", async () => {
    const user = await makeUser();
    const token = signToken(user, nowSeconds() - 29 * DAY);
    assert.equal((await call("/api/auth/refresh", token, "POST")).status, 200);
  });

  it("refuses to refresh a session past 30 days", async () => {
    const user = await makeUser();
    const token = signToken(user, nowSeconds() - 31 * DAY);
    assert.equal((await call("/api/auth/refresh", token, "POST")).status, 401);
  });

  it("rejects an over-age session on every route, not just refresh", async () => {
    // Otherwise the last token issued before the cap would outlive it by a week.
    const user = await makeUser();
    const token = signToken(user, nowSeconds() - 31 * DAY);
    assert.equal((await call("/api/auth/me", token)).status, 401);
  });
});

describe("sign-out revocation", () => {
  it("kills tokens that were captured before sign-out", async () => {
    const user = await makeUser();
    const stolen = signToken(user);

    assert.equal((await call("/api/auth/logout", signToken(user), "POST")).status, 200);
    assert.equal((await call("/api/auth/me", stolen)).status, 401);
    assert.equal((await call("/api/auth/refresh", stolen, "POST")).status, 401);
    assert.equal((await User.findById(user._id)).tokenVersion, 1);
  });

  it("lets the same user sign in again afterwards", async () => {
    const user = await makeUser();
    await call("/api/auth/logout", signToken(user), "POST");
    const reissued = signToken(await User.findById(user._id));
    assert.equal((await call("/api/auth/me", reissued)).status, 200);
  });
});

describe("tokens issued by the pre-upgrade build", () => {
  it("still authenticate when they carry a username claim", async () => {
    const user = await makeUser();
    const withName = jwt.sign({ id: user._id, username: "old_name", tv: 0, authAt: Math.floor(Date.now() / 1000) }, SECRET, {
      algorithm: "HS256",
      issuer: "broke-no-more-api",
      audience: "broke-no-more-web",
      expiresIn: "2h",
    });
    assert.equal((await call("/api/auth/me", withName)).status, 200);
  });

  it("still authenticate, so deploying doesn't sign everyone out", async () => {
    const user = await makeUser();
    assert.equal((await call("/api/auth/me", legacyToken(user))).status, 200);
  });

  it("can be refreshed, falling back to iat for the session start", async () => {
    const user = await makeUser();
    assert.equal((await call("/api/auth/refresh", legacyToken(user), "POST")).status, 200);
  });

  it("are still revoked by a sign-out", async () => {
    const user = await makeUser();
    const old = legacyToken(user);
    await call("/api/auth/logout", signToken(user), "POST");
    assert.equal((await call("/api/auth/me", old)).status, 401);
  });
});

describe("the demo sandbox", () => {
  // Demos used to be one shared, read-only account: writable would have meant
  // one visitor's edits showing up for everyone, so every action the demo was
  // advertising got a 403. Now each visitor gets their own disposable account.

  it("gives each visitor an account of their own", async () => {
    const a = await call("/api/auth/demo", null, "POST");
    const b = await call("/api/auth/demo", null, "POST");
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);

    const meA = await call("/api/auth/me", a.body.token);
    const meB = await call("/api/auth/me", b.body.token);
    assert.equal(meA.status, 200);
    assert.equal(meB.status, 200);
    assert.notEqual(meA.body.id ?? meA.body._id, meB.body.id ?? meB.body._id);
    assert.equal(meA.body.isDemo, true);
  });

  it("lets a visitor actually use it", async () => {
    const { body } = await call("/api/auth/demo", null, "POST");
    // The exact call that used to 403 — the point of the whole change.
    const res = await call("/api/auth/categories", body.token, "POST", {
      name: "Laundry",
      type: "expense",
      color: "#7CB37C",
    });
    assert.equal(res.status, 201);
  });

  it("arrives empty, the way a real account does", async () => {
    const { body } = await call("/api/auth/demo", null, "POST");
    const me = await call("/api/auth/me", body.token);
    assert.equal(me.body.demoSampleLoaded, false);
    assert.equal(await Transaction.countDocuments({ userId: me.body.id }), 0);
  });

  it("fills with sample history when the visitor asks", async () => {
    const { body } = await call("/api/auth/demo", null, "POST");
    const res = await call("/api/auth/demo/sample", body.token, "POST", {});
    assert.equal(res.status, 200);

    const me = await call("/api/auth/me", body.token);
    assert.equal(me.body.demoSampleLoaded, true);
    assert.ok((await Transaction.countDocuments({ userId: me.body.id })) > 0);
  });

  it("asks before replacing entries the visitor already logged", async () => {
    const { body } = await call("/api/auth/demo", null, "POST");
    const today = new Date().toISOString().slice(0, 10);
    const added = await call("/api/transactions", body.token, "POST", {
      type: "expense",
      category: "F & B",
      description: "My own lunch",
      amount: 6,
      date: today,
    });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const me = await call("/api/auth/me", body.token);

    // Without `replace`, nothing is touched and the client learns what's at stake.
    const asked = await call("/api/auth/demo/sample", body.token, "POST", {});
    assert.equal(asked.status, 409);
    assert.equal(asked.body.existing, 1);
    assert.equal(await Transaction.countDocuments({ userId: me.body.id }), 1);

    const replaced = await call("/api/auth/demo/sample", body.token, "POST", {
      replace: true,
    });
    assert.equal(replaced.status, 200);
    const rows = await Transaction.find({ userId: me.body.id }).lean();
    assert.ok(rows.length > 1);
    assert.ok(!rows.some((r) => r.description === "My own lunch"));
  });

  it("doesn't pile up when loaded twice", async () => {
    const { body } = await call("/api/auth/demo", null, "POST");
    const first = await call("/api/auth/demo/sample", body.token, "POST", {});
    const again = await call("/api/auth/demo/sample", body.token, "POST", {
      replace: true,
    });
    assert.equal(again.body.transactions, first.body.transactions);
    const me = await call("/api/auth/me", body.token);
    assert.equal(
      await Transaction.countDocuments({ userId: me.body.id }),
      first.body.transactions
    );
  });

  it("never loads sample data into a real account", async () => {
    // Loading deletes every transaction first, so this is the one that matters.
    const user = await makeUser();
    const when = new Date();
    await Transaction.create({
      userId: user._id,
      type: "expense",
      category: "F & B",
      description: "Real lunch",
      amount: 8,
      date: when,
      year: when.getUTCFullYear(),
      month: when.getUTCMonth(),
    });

    for (const replace of [false, true]) {
      const res = await call("/api/auth/demo/sample", signToken(user), "POST", { replace });
      assert.equal(res.status, 403);
    }
    assert.equal(await Transaction.countDocuments({ userId: user._id }), 1);
  });

  it("takes the sandbox away when the visitor signs out", async () => {
    const { body } = await call("/api/auth/demo", null, "POST");
    const me = await call("/api/auth/me", body.token);
    const id = me.body.id ?? me.body._id;

    assert.equal((await call("/api/auth/logout", body.token, "POST")).status, 200);
    assert.equal(await User.countDocuments({ _id: id }), 0);
    // The rows go with it; a TTL on the user alone would orphan these.
    assert.equal(await Transaction.countDocuments({ userId: id }), 0);
  });

  it("sweeps sandboxes that were left open, and their data with them", async () => {
    const stale = await makeUser({
      isDemo: true,
      demoExpiresAt: new Date(Date.now() - 1000),
    });
    const when = new Date();
    await Transaction.create({
      userId: stale._id,
      type: "expense",
      category: "F & B",
      description: "Old demo lunch",
      amount: 8,
      date: when,
      year: when.getUTCFullYear(),
      month: when.getUTCMonth(),
    });

    // The next visitor's arrival is what triggers the sweep.
    await call("/api/auth/demo", null, "POST");

    assert.equal(await User.countDocuments({ _id: stale._id }), 0);
    assert.equal(await Transaction.countDocuments({ userId: stale._id }), 0);
  });

  it("leaves a sandbox that is still in use alone", async () => {
    const live = await makeUser({
      isDemo: true,
      demoExpiresAt: new Date(Date.now() + 60_000),
    });
    await call("/api/auth/demo", null, "POST");
    assert.equal(await User.countDocuments({ _id: live._id }), 1);
  });

  it("caps live sandboxes, evicting the oldest with its data to make room", async () => {
    const { evictDemosToCap } = await import("../lib/demoSeed.js");
    // No per-test cleanup in this file, so isolate from sandboxes other tests
    // left behind before asserting on exact counts.
    await User.deleteMany({ isDemo: true });

    // Three live sandboxes; a smaller expiry means created earlier, so `oldest`
    // is first in line for eviction.
    const mk = (ms) =>
      makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() + ms) });
    const oldest = await mk(1000);
    const mid = await mk(2000);
    const newest = await mk(3000);
    const when = new Date();
    await Transaction.create({
      userId: oldest._id,
      type: "expense",
      category: "F & B",
      description: "Old demo lunch",
      amount: 8,
      date: when,
      year: when.getUTCFullYear(),
      month: when.getUTCMonth(),
    });

    // It runs once a new sandbox exists, so a cap of 2 keeps the newest two:
    // exactly the oldest is evicted, and its transactions go with it (the same
    // cascade the sweep uses).
    const removed = await evictDemosToCap(2);
    assert.equal(removed, 1);
    assert.equal(await User.countDocuments({ _id: oldest._id }), 0);
    assert.equal(await Transaction.countDocuments({ userId: oldest._id }), 0);
    assert.equal(await User.countDocuments({ _id: mid._id }), 1);
    assert.equal(await User.countDocuments({ _id: newest._id }), 1);
  });
});
