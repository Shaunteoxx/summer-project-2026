// A demo sandbox lives 24 hours: after that its token is dead, swept or not.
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
