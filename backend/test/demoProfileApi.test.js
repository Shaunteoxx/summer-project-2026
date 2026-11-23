// ADR 0006: a demo is an anonymous, throwaway identity, so it can't change its
// username. The refusal comes before any validation so the rules stay hidden.
// Avatar, time zone and the tours setting stay editable.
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
let signToken;

const patch = async (token, body) => {
  const res = await fetch(`${base}/api/auth/profile`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

let seq = 0;
const makeUser = async (overrides = {}) => {
  seq += 1;
  const user = await User.create({
    googleId: `google-dp${seq}`,
    username: `dpuser${seq}`,
    email: `dpuser${seq}@example.com`,
    ...overrides,
  });
  return { user, token: signToken(user) };
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("demoprofiletest"),
    JWT_SECRET: SECRET,
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  const { app } = await import("../index.js");
  ({ default: User } = await import("../models/User.js"));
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
  await User.deleteMany({});
});

describe("a demo can't rename itself", () => {
  it("answers 403 with the demo shape and leaves the username alone", async () => {
    const { user, token } = await makeUser({ isDemo: true });
    const { status, body } = await patch(token, { username: "freshname" });
    assert.equal(status, 403);
    assert.equal(body.demo, true);
    assert.equal(typeof body.message, "string");
    assert.equal((await User.findById(user._id)).username, user.username);
  });

  it("answers 403, not a 400 that reveals the rules, for blank, too-short and non-string names", async () => {
    const { user, token } = await makeUser({ isDemo: true });
    for (const username of ["", "  ", "a", "bad name!", 42, { a: 1 }, ["x"], null]) {
      const { status, body } = await patch(token, { username });
      assert.equal(status, 403, JSON.stringify(username));
      assert.equal(body.demo, true);
    }
    assert.equal((await User.findById(user._id)).username, user.username);
  });

  it("answers 403 for the name it already has, and for a taken one, without saying which", async () => {
    const { user, token } = await makeUser({ isDemo: true });
    await makeUser({ username: "taken_name" });
    const same = await patch(token, { username: user.username });
    const taken = await patch(token, { username: "taken_name" });
    assert.equal(same.status, 403);
    assert.equal(taken.status, 403);
    assert.deepEqual(same.body, taken.body);
  });

  it("refuses the whole request, so an avatar sent with a username isn't half-applied", async () => {
    const { user, token } = await makeUser({ isDemo: true });
    const { status } = await patch(token, { username: "freshname", avatar: "cat" });
    assert.equal(status, 403);
    const fresh = await User.findById(user._id);
    assert.equal(fresh.avatar ?? "", "");
  });

  it("still lets a demo change its avatar, time zone and tours setting", async () => {
    const { token } = await makeUser({ isDemo: true });
    const { status, body } = await patch(token, {
      avatar: "cat",
      timezone: "Asia/Singapore",
      toursOff: true,
    });
    assert.equal(status, 200);
    assert.equal(body.avatar, "cat");
    assert.equal(body.timezone, "Asia/Singapore");
    assert.equal(body.toursOff, true);
  });

  it("still lets a real account rename", async () => {
    const { token } = await makeUser();
    const { status, body } = await patch(token, { username: "renamed_ok" });
    assert.equal(status, 200);
    assert.equal(body.username, "renamed_ok");
  });
});
