// GET /api/jobs/stats: the daily checker's sign-up counts. Guarded like the
// notifications job: a constant-time X-Cron-Secret, and 404 when none is set.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

const CRON_SECRET = "test-cron-secret-at-least-32-characters-long";
const DAY = 24 * 60 * 60 * 1000;

let mongo;
let server;
let base;
let User;

const stats = async (headers = {}) => {
  const res = await fetch(`${base}/api/jobs/stats`, { headers });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => ({})) };
};
const authed = () => stats({ "X-Cron-Secret": CRON_SECRET });

let seq = 0;
const makeUser = (ageMs, overrides = {}) => {
  seq += 1;
  return User.create({
    googleId: `google-s${seq}`,
    username: `suser${seq}`,
    email: `suser${seq}@example.com`,
    createdAt: new Date(Date.now() - ageMs),
    ...overrides,
  });
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("statstest"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
    CRON_SECRET,
  });
  const { app } = await import("../index.js");
  ({ default: User } = await import("../models/User.js"));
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

beforeEach(() => User.deleteMany({}));

describe("GET /api/jobs/stats guard", () => {
  it("401s a missing, blank or wrong secret", async () => {
    for (const headers of [{}, { "X-Cron-Secret": "" }, { "X-Cron-Secret": "wrong" }]) {
      assert.equal((await stats(headers)).status, 401);
    }
  });

  it("401s a repeated header and a huge one", async () => {
    // fetch folds repeated headers into "a, b"; neither half is the secret.
    const repeated = `${CRON_SECRET}, ${CRON_SECRET}`;
    assert.equal((await stats({ "X-Cron-Secret": repeated })).status, 401);
    assert.equal((await stats({ "X-Cron-Secret": "x".repeat(6000) })).status, 401);
  });

  it("answers the right secret, and never touches a user session", async () => {
    const user = await makeUser(0);
    const res = await stats({ "X-Cron-Secret": CRON_SECRET, Authorization: "Bearer junk" });
    assert.equal(res.status, 200);
    const fresh = await User.findById(user._id).select("+tokenVersion");
    assert.equal(fresh.tokenVersion ?? 0, user.tokenVersion ?? 0);
  });

  it("sits under the /api rate limiter", async () => {
    const res = await authed();
    assert.ok(res.headers.get("ratelimit-limit") ?? res.headers.get("ratelimit"));
  });
});

describe("GET /api/jobs/stats counts", () => {
  it("reports an empty database as zeroes, with since 24h back", async () => {
    const before = Date.now();
    const { body } = await authed();
    assert.deepEqual(body.signups, { real: 0, demo: 0 });
    assert.deepEqual(body.users, { real: 0 });
    const since = new Date(body.since).getTime();
    assert.ok(since >= before - DAY && since <= Date.now() - DAY + 1000);
    assert.match(body.since, /Z$/);
  });

  it("counts real and demo sign-ups separately", async () => {
    await makeUser(1000);
    await makeUser(2000);
    await makeUser(3000, { isDemo: true });
    const { body } = await authed();
    assert.deepEqual(body.signups, { real: 2, demo: 1 });
  });

  it("includes 24h minus 1s and excludes 24h plus 1s, for both kinds", async () => {
    await makeUser(DAY - 1000);
    await makeUser(DAY + 1000);
    await makeUser(DAY - 1000, { isDemo: true });
    await makeUser(DAY + 1000, { isDemo: true });
    const { body } = await authed();
    assert.deepEqual(body.signups, { real: 1, demo: 1 });
  });

  it("counts every real user in users.real, never demos", async () => {
    await makeUser(5 * DAY);
    await makeUser(1000);
    await makeUser(1000, { isDemo: true });
    const { body } = await authed();
    assert.deepEqual(body.users, { real: 2 });
  });
});
