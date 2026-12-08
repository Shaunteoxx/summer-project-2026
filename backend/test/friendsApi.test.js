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

describe("removing a friend (ADR 0044)", () => {
  const remove = (me, id) => call(`/api/friends/${id}`, signToken(me), "DELETE");

  it("takes each person out of the other's friends", async () => {
    const them = await makeUser();
    const me = await makeUser({ friends: [them._id] });
    await User.updateOne({ _id: them._id }, { friends: [me._id] });
    const res = await remove(me, them._id);
    assert.equal(res.status, 200);
    assert.deepEqual((await User.findById(me._id).lean()).friends, []);
    assert.deepEqual((await User.findById(them._id).lean()).friends, []);
  });

  it("leaves neither on the other's leaderboard", async () => {
    const them = await makeUser();
    const other = await makeUser();
    const me = await makeUser({ friends: [them._id, other._id] });
    await User.updateOne({ _id: them._id }, { friends: [me._id] });
    await remove(me, them._id);
    const board = async (u) => {
      const res = await call("/api/friends/comparison", signToken(u));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return res.body.leaderboard.map((r) => r.id);
    };
    assert.deepEqual((await board(me)).sort(), [String(me._id), String(other._id)].sort());
    assert.deepEqual(await board(them), [String(them._id)]);
  });

  it("keeps everyone else's friendships", async () => {
    const them = await makeUser();
    const other = await makeUser();
    const me = await makeUser({ friends: [them._id, other._id] });
    await User.updateOne({ _id: other._id }, { friends: [me._id] });
    await remove(me, them._id);
    assert.deepEqual((await User.findById(me._id).lean()).friends.map(String), [String(other._id)]);
    assert.deepEqual((await User.findById(other._id).lean()).friends.map(String), [String(me._id)]);
  });

  it("answers 404 for someone who isn't a friend", async () => {
    const stranger = await makeUser();
    const me = await makeUser();
    assert.equal((await remove(me, stranger._id)).status, 404);
  });

  it("answers 404 for a second removal and for a malformed id", async () => {
    const them = await makeUser();
    const me = await makeUser({ friends: [them._id] });
    assert.equal((await remove(me, them._id)).status, 200);
    assert.equal((await remove(me, them._id)).status, 404);
    assert.equal((await remove(me, "not-an-id")).status, 404);
  });

  it("still removes a friend whose account is gone", async () => {
    const ghost = new mongoose.Types.ObjectId();
    const me = await makeUser({ friends: [ghost] });
    assert.equal((await remove(me, ghost)).status, 200);
    assert.deepEqual((await User.findById(me._id).lean()).friends, []);
  });

  it("is closed to a demo (ADR 0006)", async () => {
    const them = await makeUser();
    const demo = await makeUser({ isDemo: true, friends: [them._id] });
    assert.equal((await remove(demo, them._id)).status, 403);
    assert.equal((await User.findById(demo._id).lean()).friends.length, 1);
  });

  it("needs a signed-in user", async () => {
    assert.equal((await call(`/api/friends/${new mongoose.Types.ObjectId()}`, null, "DELETE")).status, 401);
  });
});

// ADR 0044 addendum: one account can't flood strangers' Requests lists. Twenty
// requests may wait for an answer at once; the 21st is refused, like a
// duplicate, until one of them is accepted or declined.
describe("pending friend request cap (ADR 0044 addendum)", () => {
  const send = (me, id) => call(`/api/friends/request/${id}`, signToken(me), "POST");
  const incoming = async (u) => (await call("/api/friends/requests", signToken(u))).body.map((r) => r.id);

  // Twenty strangers, each already holding a request from `me`.
  const atCap = async () => {
    const me = await makeUser();
    const asked = [];
    for (let i = 0; i < 20; i += 1) asked.push(await makeUser({ friendRequests: [me._id] }));
    return { me, asked };
  };

  it("sends twenty, then refuses the 21st with a plain message", async () => {
    const me = await makeUser();
    for (let i = 0; i < 20; i += 1) {
      const res = await send(me, (await makeUser())._id);
      assert.equal(res.status, 200, `request ${i + 1}: ${JSON.stringify(res.body)}`);
    }
    const next = await makeUser();
    const res = await send(me, next._id);
    assert.equal(res.status, 400);
    assert.match(res.body.message, /20 friend requests/);
    assert.deepEqual(await incoming(next), [], "the 21st never reaches them");
  });

  it("frees a slot when one is accepted", async () => {
    const { me, asked } = await atCap();
    const next = await makeUser();
    assert.equal((await send(me, next._id)).status, 400);
    assert.equal((await call(`/api/friends/accept/${me._id}`, signToken(asked[0]), "POST")).status, 200);
    assert.equal((await send(me, next._id)).status, 200);
    assert.deepEqual(await incoming(next), [String(me._id)]);
  });

  it("frees a slot when one is declined", async () => {
    const { me, asked } = await atCap();
    const next = await makeUser();
    assert.equal((await send(me, next._id)).status, 400);
    assert.equal((await call(`/api/friends/decline/${me._id}`, signToken(asked[0]), "POST")).status, 200);
    assert.equal((await send(me, next._id)).status, 200);
  });

  it("counts only requests I sent, not ones waiting for me", async () => {
    const admirers = [];
    for (let i = 0; i < 20; i += 1) admirers.push((await makeUser())._id);
    const me = await makeUser({ friendRequests: admirers });
    assert.equal((await send(me, (await makeUser())._id)).status, 200);
  });

  it("doesn't count anyone else's requests against me", async () => {
    const { asked } = await atCap();
    const me = await makeUser();
    assert.equal((await send(me, asked[0]._id)).status, 200);
  });
});
