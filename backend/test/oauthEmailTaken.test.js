// Ticket 18: Google returns a new account id for an email another user holds
// (a re-created Google account). Sign-in goes back to the sign-in screen with a
// reason, and nothing is linked or changed.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import passport from "passport";

let mongo;
let server;
let base;
let User;

const NONCE = "0123456789abcdef0123456789abcdef";
const get = (path, headers) => fetch(`${base}${path}`, { redirect: "manual", headers });

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("oauthemailtaken"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  const { app } = await import("../index.js");
  User = (await import("../models/User.js")).default;
  await mongoose.connect(process.env.MONGO_URI);
  await User.init();
  const strategy = passport._strategy("google");
  strategy._oauth2.getOAuthAccessToken = (code, params, done) => done(null, "access", "refresh", {});
  strategy.userProfile = (token, done) =>
    done(null, {
      id: "g-new",
      displayName: "Re Created",
      emails: [{ value: "taken@example.com" }],
    });
  server = app.listen(0);
  await once(server, "listening");
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

async function callback() {
  const start = await get(`/api/auth/google?nonce=${NONCE}`);
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const cookie = (start.headers.get("set-cookie") || "").split(";")[0];
  return get(`/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`, {
    Cookie: cookie,
  });
}

describe("Google sign-in when the email already belongs to another account", () => {
  it("goes back to sign-in with a reason, and links or changes nothing", async () => {
    await User.create({ googleId: "g-old", username: "owner", email: "taken@example.com" });

    const res = await callback();

    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "http://localhost:5173/login?error=email-taken");
    const users = await User.find({}).lean();
    assert.equal(users.length, 1);
    assert.equal(users[0].googleId, "g-old");
    assert.equal(users[0].username, "owner");
  });
});
