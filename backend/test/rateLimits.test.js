// Ticket 23: every request counts against a rate limit, including bodies the
// JSON parser refuses and the database-pinging health routes. /healthz touches
// no database, so it stays unlimited, and /readyz has its own generous bucket
// so a flood of API calls can never starve Cloud Run's probes.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongo;
let server;
let base;

const remaining = (res) => Number(res.headers.get("ratelimit-remaining"));
const post = (path, body, headers = { "Content-Type": "application/json" }) =>
  fetch(`${base}${path}`, { method: "POST", headers, body });

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("ratelimits"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  const { app } = await import("../index.js");
  await mongoose.connect(process.env.MONGO_URI);
  server = app.listen(0);
  await once(server, "listening");
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

describe("rate limits count every request", () => {
  it("counts a body over 16 kB, answering 413 with rate-limit headers", async () => {
    const first = await post("/api/transactions", JSON.stringify({ description: "x".repeat(17 * 1024) }));
    assert.equal(first.status, 413);
    assert.ok(first.headers.get("ratelimit-limit") ?? first.headers.get("ratelimit"));
    const second = await post("/api/transactions", JSON.stringify({ description: "x".repeat(17 * 1024) }));
    assert.equal(remaining(second), remaining(first) - 1);
  });

  it("counts a malformed JSON body, answering 400 with rate-limit headers", async () => {
    const first = await post("/api/transactions", "{not json");
    assert.equal(first.status, 400);
    assert.ok(first.headers.get("ratelimit-limit") ?? first.headers.get("ratelimit"));
    const second = await post("/api/transactions", "{not json");
    assert.equal(remaining(second), remaining(first) - 1);
  });

  it("counts /api/health and /readyz, which ping the database", async () => {
    for (const path of ["/api/health", "/readyz"]) {
      const first = await fetch(`${base}${path}`);
      assert.equal(first.status, 200, path);
      const second = await fetch(`${base}${path}`);
      assert.equal(remaining(second), remaining(first) - 1, path);
    }
  });

  it("leaves /healthz, which touches no database, unlimited", async () => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("ratelimit-limit"), null);
  });

  it("keeps probes working after the API limit is spent", async () => {
    let status;
    for (let i = 0; i < 320 && status !== 429; i += 1) {
      status = (await fetch(`${base}/api/transactions`)).status;
    }
    assert.equal(status, 429);
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
    assert.equal((await fetch(`${base}/readyz`)).status, 200);
  });

  it("still answers 429 to a flood of /readyz", async () => {
    let status;
    for (let i = 0; i < 700 && status !== 429; i += 1) {
      status = (await fetch(`${base}/readyz`)).status;
    }
    assert.equal(status, 429);
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
  });
});
