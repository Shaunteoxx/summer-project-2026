// Ticket 26: the SPA's sign-in nonce goes out to Google inside the OAuth state
// and comes back with the token, so the app can tell its own sign-in from a link.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import passport from "passport";

let mongo;
let server;
let base;

const get = (path, headers) => fetch(`${base}${path}`, { redirect: "manual", headers });

const NONCE = "0123456789abcdef0123456789abcdef";

/** Starts a sign-in and returns where it points and what it left behind. */
async function start(query) {
  const res = await get(`/api/auth/google${query}`);
  const location = res.headers.get("location") || "";
  return {
    location,
    state: location ? new URL(location, base).searchParams.get("state") : null,
    cookie: (res.headers.get("set-cookie") || "").split(";")[0],
  };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("oauthnonce"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  const { app } = await import("../index.js");
  await mongoose.connect(process.env.MONGO_URI);
  // Google's two server-to-server calls, answered locally.
  const strategy = passport._strategy("google");
  strategy._oauth2.getOAuthAccessToken = (code, params, done) => done(null, "access", "refresh", {});
  strategy.userProfile = (token, done) =>
    done(null, { id: "g-nonce", displayName: "Nonce User", emails: [{ value: "n@example.com" }] });
  server = app.listen(0);
  await once(server, "listening");
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

describe("Google sign-in nonce", () => {
  it("comes back in the redirect fragment beside the token", async () => {
    const { state, cookie } = await start(`?nonce=${NONCE}`);
    const res = await get(`/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`, {
      Cookie: cookie,
    });
    const target = new URL(res.headers.get("location"));
    assert.equal(target.origin + target.pathname, "http://localhost:5173/auth/callback");
    assert.equal(target.search, "");
    const hash = new URLSearchParams(target.hash.slice(1));
    assert.equal(hash.get("nonce"), NONCE);
    assert.ok(hash.get("token"));
  });

  it("can't be swapped on the way back", async () => {
    const { state, cookie } = await start(`?nonce=${NONCE}`);
    const forged = state.replace(NONCE, "f".repeat(32));
    assert.notEqual(forged, state);
    const res = await get(`/api/auth/google/callback?code=abc&state=${encodeURIComponent(forged)}`, {
      Cookie: cookie,
    });
    assert.equal(res.headers.get("location"), "http://localhost:5173/login?error=oauth");
  });

  // Security review (ticket 11): a cookie that isn't valid percent-encoding
  // threw out of the callback as a 500 on the API's own page.
  it("sends a malformed state cookie back to sign-in", async () => {
    const { state } = await start(`?nonce=${NONCE}`);
    const res = await get(`/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`, {
      Cookie: "bnm_oauth_state=%E0%A4%A",
    });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "http://localhost:5173/login?error=oauth");
  });

  const refused = {
    missing: "",
    blank: "?nonce=",
    short: "?nonce=abc",
    huge: `?nonce=${"a".repeat(4000)}`,
    "a list": `?nonce=${NONCE}&nonce=${NONCE}`,
    "an object": `?nonce[a]=${NONCE}`,
    "carrying fragment syntax": `?nonce=${NONCE}%26token%3Dx`,
  };
  for (const [name, query] of Object.entries(refused)) {
    it(`refuses to start when the nonce is ${name}`, async () => {
      const { location, cookie } = await start(query);
      assert.equal(location, "http://localhost:5173/login?error=oauth");
      assert.equal(cookie, "");
    });
  }
});
