// Ticket 25: a category that isn't text is refused with `category must be
// text`, like every other text field, instead of being coerced ("F & B" from
// ["F & B"]).
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongo;
let server;
let base;
let token;

const call = async (path, method, body) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

const todayYmd = () => new Date().toISOString().slice(0, 10);
const transaction = (category) => ({
  description: "Coffee",
  amount: 3.5,
  type: "expense",
  category,
  date: todayYmd(),
});
const rule = (category) => ({
  description: "Bus pass",
  amount: 20,
  type: "expense",
  category,
  frequency: "monthly",
  dayOfMonth: 5,
});
const NOT_TEXT = [["F & B"], { name: "F & B" }, 5];

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("categorytext"),
    JWT_SECRET: "test-jwt-secret-at-least-32-characters-long",
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });
  const { app } = await import("../index.js");
  const { default: User } = await import("../models/User.js");
  const { signToken } = await import("../middleware/auth.js");
  await mongoose.connect(process.env.MONGO_URI);
  const user = await User.create({
    googleId: "google-cat1",
    username: "catuser",
    email: "catuser@example.com",
  });
  token = signToken(user);
  server = app.listen(0);
  await once(server, "listening");
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

describe("category must be text", () => {
  it("refuses a non-text category when adding a transaction", async () => {
    for (const bad of NOT_TEXT) {
      const res = await call("/api/transactions", "POST", transaction(bad));
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.equal(res.body.message, "category must be text", JSON.stringify(bad));
    }
    assert.equal((await call("/api/transactions", "POST", transaction("F & B"))).status, 201);
  });

  it("refuses a non-text category when editing a transaction", async () => {
    const made = await call("/api/transactions", "POST", transaction("F & B"));
    for (const bad of NOT_TEXT) {
      const res = await call(`/api/transactions/${made.body._id}`, "PATCH", { category: bad });
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.equal(res.body.message, "category must be text", JSON.stringify(bad));
    }
  });

  it("refuses a non-text category when adding a repeating entry", async () => {
    for (const bad of NOT_TEXT) {
      const res = await call("/api/auth/recurring", "POST", rule(bad));
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.equal(res.body.message, "category must be text", JSON.stringify(bad));
    }
    assert.equal((await call("/api/auth/recurring", "POST", rule("Transport"))).status, 201);
  });

  it("refuses a non-text category when editing a repeating entry", async () => {
    const made = await call("/api/auth/recurring", "POST", rule("Transport"));
    const id = made.body._id ?? made.body.recurring?._id ?? made.body.id;
    for (const bad of NOT_TEXT) {
      const res = await call(`/api/auth/recurring/${id}`, "PATCH", { category: bad });
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.equal(res.body.message, "category must be text", JSON.stringify(bad));
    }
  });
});
