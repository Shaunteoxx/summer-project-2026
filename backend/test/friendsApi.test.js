// Friends over HTTP: what search reveals (ADR 0044) and who can be removed.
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
    googleId: `google-f${seq}`,
    username: `fuser${seq}`,
    email: `fuser${seq}@example.com`,
    ...overrides,
  });
};

const PHOTO = "https://lh3.googleusercontent.com/a/photo";

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("friendsapi"),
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

describe("friend search photos (ADR 0044)", () => {
  const search = async (me, name) => {
    const res = await call(`/api/friends/search?q=${name}`, signToken(me));
    assert.equal(res.status, 200);
    return res.body.find((r) => r.username === name);
  };

  it("sends no Google photo for a stranger", async () => {
    const me = await makeUser();
    const stranger = await makeUser({ username: "photostranger", profilePicture: PHOTO });
    const row = await search(me, "photostranger");
    assert.equal(row.id, String(stranger._id));
    assert.equal(row.status, "none");
    assert.ok(!row.profilePicture, "no photo URL for a non-friend");
    assert.ok(!JSON.stringify(row).includes("googleusercontent"));
  });

  it("still sends the Twemoji avatar a stranger chose", async () => {
    const me = await makeUser();
    await makeUser({ username: "catperson", avatar: "cat", profilePicture: PHOTO });
    const row = await search(me, "catperson");
    assert.equal(row.avatar, "cat");
    assert.ok(!row.profilePicture);
  });

  it("sends no photo while a request I sent is pending", async () => {
    const them = await makeUser({ username: "pendingperson", profilePicture: PHOTO });
    const me = await makeUser();
    await User.updateOne({ _id: them._id }, { friendRequests: [me._id] });
    const row = await search(me, "pendingperson");
    assert.equal(row.status, "pending");
    assert.ok(!row.profilePicture);
  });

  it("sends no photo while their request to me is waiting", async () => {
    const them = await makeUser({ username: "incomingperson", profilePicture: PHOTO });
    const me = await makeUser({ friendRequests: [] });
    await User.updateOne({ _id: me._id }, { friendRequests: [them._id] });
    const row = await search(me, "incomingperson");
    assert.equal(row.status, "incoming");
    assert.ok(!row.profilePicture);
  });

  it("keeps the photo for a friend, in search and on the friends list", async () => {
    const them = await makeUser({ username: "realfriend", profilePicture: PHOTO });
    const me = await makeUser({ friends: [them._id] });
    const row = await search(me, "realfriend");
    assert.equal(row.status, "friends");
    assert.equal(row.profilePicture, PHOTO);
    const list = await call("/api/friends", signToken(me));
    assert.equal(list.body[0].profilePicture, PHOTO);
  });
});
