// What a demo sandbox may not do (ADR 0006: no Friends) and how long it lives.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongo;
let server;
let base;
let User;
let signToken;
let retireDemoUser;
let sweepExpiredDemoUsers;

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
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("demolimits"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  const { app } = await import("../index.js");
  ({ default: User } = await import("../models/User.js"));
  ({ signToken } = await import("../middleware/auth.js"));
  ({ retireDemoUser, sweepExpiredDemoUsers } = await import("../lib/demoSeed.js"));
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

describe("demos can't use Friends", () => {
  it("answers 403 to every friends route", async () => {
    const real = await makeUser({ username: "realshaun" });
    const { body } = await call("/api/auth/demo", null, "POST");
    const t = body.token;
    const id = real._id;
    const attempts = [
      ["/api/friends", "GET"],
      ["/api/friends/search?q=real", "GET"],
      ["/api/friends/requests", "GET"],
      ["/api/friends/comparison", "GET"],
      [`/api/friends/request/${id}`, "POST"],
      [`/api/friends/accept/${id}`, "POST"],
      [`/api/friends/decline/${id}`, "POST"],
    ];
    for (const [path, method] of attempts) {
      const res = await call(path, t, method);
      assert.equal(res.status, 403, `${method} ${path}`);
    }
    const after = await User.findById(id).lean();
    assert.equal(after.friendRequests.length, 0);
  });

  it("still lets a real user use Friends", async () => {
    const a = await makeUser();
    const res = await call("/api/friends", signToken(a));
    assert.equal(res.status, 200);
  });

  it("leaves no demo id in a real user's friends or requests once retired", async () => {
    const { body } = await call("/api/auth/demo", null, "POST");
    const demo = await User.findOne({ isDemo: true }).sort({ createdAt: -1 });
    const real = await makeUser({ friends: [demo._id], friendRequests: [demo._id] });
    assert.ok(body.token);
    await retireDemoUser(demo._id);
    const after = await User.findById(real._id).lean();
    assert.deepEqual(after.friends, []);
    assert.deepEqual(after.friendRequests, []);
  });

  it("leaves no demo id behind when the sweep collects it", async () => {
    const demo = await makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() - 1000) });
    const real = await makeUser({ friends: [demo._id], friendRequests: [demo._id] });
    await sweepExpiredDemoUsers();
    const after = await User.findById(real._id).lean();
    assert.deepEqual(after.friends, []);
    assert.deepEqual(after.friendRequests, []);
  });

  it("refuses to accept a request from a user who no longer exists", async () => {
    const ghost = new mongoose.Types.ObjectId();
    const me = await makeUser({ friendRequests: [ghost] });
    const res = await call(`/api/friends/accept/${ghost}`, signToken(me), "POST");
    assert.equal(res.status, 400);
    const after = await User.findById(me._id).lean();
    assert.deepEqual(after.friends, []);
  });
});
