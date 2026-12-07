// With no CRON_SECRET the stats route does not exist, whatever the header says.
import { after, before, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongo;
let server;
let base;

before(async () => {
  mongo = await MongoMemoryServer.create();
  delete process.env.CRON_SECRET;
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("statsoff"),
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
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

it("404s with or without a header", async () => {
  for (const headers of [{}, { "X-Cron-Secret": "anything" }]) {
    const res = await fetch(`${base}/api/jobs/stats`, { headers });
    assert.equal(res.status, 404);
  }
});
