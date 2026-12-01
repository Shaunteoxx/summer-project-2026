// ADR 0015: an optional display name that only greets you. Set through
// PATCH /api/auth/profile, read back on /me and on Home's stats. Trimmed;
// blank or only spaces clears it; any script and emoji; at most
// DISPLAY_NAME_MAX characters as a person counts them; anything that isn't
// text is a 400 (black-box finding 5). Friends never see or search by it.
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

const call = async (method, path, token, body) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const patch = (token, body) => call("PATCH", "/api/auth/profile", token, body);
const me = async (token) => (await call("GET", "/api/auth/me", token)).body;

let seq = 0;
const makeUser = async (overrides = {}) => {
  seq += 1;
  const user = await User.create({
    googleId: `google-dn${seq}`,
    username: `dnuser${seq}`,
    email: `dnuser${seq}@example.com`,
    ...overrides,
  });
  return { user, token: signToken(user) };
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("displaynametest"),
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

describe("setting a display name", () => {
  it("starts blank, so the greeting falls back to the username", async () => {
    const { token } = await makeUser();
    assert.equal((await me(token)).displayName, "");
  });

  it("sets, changes and returns it, on /me and on Home's stats", async () => {
    const { token } = await makeUser();
    const first = await patch(token, { displayName: "Shaun" });
    assert.equal(first.status, 200);
    assert.equal(first.body.displayName, "Shaun");

    const second = await patch(token, { displayName: "Shaun Teo" });
    assert.equal(second.body.displayName, "Shaun Teo");
    assert.equal((await me(token)).displayName, "Shaun Teo");

    const home = await call("GET", "/api/auth/home", token);
    assert.equal(home.status, 200);
    assert.equal(home.body.displayName, "Shaun Teo");
  });

  it("trims it", async () => {
    const { token } = await makeUser();
    const { body } = await patch(token, { displayName: "   Mei Ling  " });
    assert.equal(body.displayName, "Mei Ling");
  });

  it("clears it when sent blank or only spaces", async () => {
    const { token } = await makeUser();
    for (const blank of ["", "    ", "\t \n"]) {
      await patch(token, { displayName: "Shaun" });
      const { status, body } = await patch(token, { displayName: blank });
      assert.equal(status, 200, JSON.stringify(blank));
      assert.equal(body.displayName, "", JSON.stringify(blank));
      assert.equal((await me(token)).displayName, "");
    }
  });

  it("accepts any script and emoji", async () => {
    const { token } = await makeUser();
    for (const name of ["陈美玲", "Zoë 🐼", "محمد", "தமிழ்", "👨‍👩‍👧‍👦"]) {
      const { status, body } = await patch(token, { displayName: name });
      assert.equal(status, 200, name);
      assert.equal(body.displayName, name);
    }
  });

  it("leaves it alone when a save doesn't mention it", async () => {
    const { token } = await makeUser();
    await patch(token, { displayName: "Shaun" });
    await patch(token, { avatar: "cat" });
    assert.equal((await me(token)).displayName, "Shaun");
  });
});

describe("the cap", () => {
  it("allows 20 characters, counting an emoji or a wide character as one", async () => {
    const { token } = await makeUser();
    for (const name of ["a".repeat(20), "陈".repeat(20), "👍🏽".repeat(20), "👨‍👩‍👧‍👦".repeat(20)]) {
      const { status, body } = await patch(token, { displayName: name });
      assert.equal(status, 200, name);
      assert.equal(body.displayName, name);
    }
  });

  it("refuses 21 with 400 and keeps the name it had", async () => {
    const { token } = await makeUser();
    await patch(token, { displayName: "Shaun" });
    for (const name of ["a".repeat(21), "陈".repeat(21), "🐼".repeat(21)]) {
      const { status, body } = await patch(token, { displayName: name });
      assert.equal(status, 400, name);
      assert.equal(typeof body.message, "string");
    }
    assert.equal((await me(token)).displayName, "Shaun");
  });

  it("counts after trimming, so spaces around 20 characters are fine", async () => {
    const { token } = await makeUser();
    const { status } = await patch(token, { displayName: `  ${"b".repeat(20)}  ` });
    assert.equal(status, 200);
  });

  it("refuses a huge one", async () => {
    const { token } = await makeUser();
    const { status } = await patch(token, { displayName: "x".repeat(10_000) });
    assert.equal(status, 400);
  });

  it("refuses a pile of combining marks stacked on one letter", async () => {
    const { token } = await makeUser();
    const { status } = await patch(token, { displayName: `a${"́".repeat(500)}` });
    assert.equal(status, 400);
  });
});

// ADR 0023: Home must greet someone you can see, on one line.
describe("characters you can't see", () => {
  it("refuses with 400 a name made only of them, and keeps the name it had", async () => {
    const { token } = await makeUser();
    await patch(token, { displayName: "Shaun" });
    for (const name of [
      "\u200B", // zero-width space
      "\u200C\u200D", // zero-width non-joiner and joiner
      "\u2060", // word joiner
      "\uFEFF", // byte-order mark
      " \u200B\u200B ", // with spaces around
      "\u3164", // Hangul filler
      "\u2800", // braille blank
    ]) {
      const { status, body } = await patch(token, { displayName: name });
      assert.equal(status, 400, JSON.stringify(name));
      assert.equal(body.message, "Type a name you can see, or clear the field.");
    }
    assert.equal((await me(token)).displayName, "Shaun");
  });

  it("refuses with 400 a line break or control character inside the name", async () => {
    const { token } = await makeUser();
    await patch(token, { displayName: "Shaun" });
    for (const name of ["Mei\nLing", "Mei\r\nLing", "Mei\u2028Ling", "Mei\tLing", "Mei\u0000", "\u0007Mei", "Mei\u001BLing", "Mei\u007F", "Mei\u0085Ling"]) {
      const { status, body } = await patch(token, { displayName: name });
      assert.equal(status, 400, JSON.stringify(name));
      assert.equal(body.message, "Keep it on one line, with no tabs or hidden characters.");
    }
    assert.equal((await me(token)).displayName, "Shaun");
  });

  it("still trims line breaks and tabs from the ends", async () => {
    const { token } = await makeUser();
    const { status, body } = await patch(token, { displayName: "\t Mei Ling \n" });
    assert.equal(status, 200);
    assert.equal(body.displayName, "Mei Ling");
  });

  it("keeps the joiners an emoji or a script needs inside a name", async () => {
    const { token } = await makeUser();
    for (const name of ["\u{1F469}\u{1F3FD}\u200D\u{1F4BB} Mei", "\u{1F3F3}\uFE0F\u200D\u{1F308}", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"]) {
      const { status, body } = await patch(token, { displayName: name });
      assert.equal(status, 200, name);
      assert.equal(body.displayName, name);
    }
  });
});

describe("anything that isn't text", () => {
  it("is refused with 400 and changes nothing", async () => {
    const { token } = await makeUser();
    await patch(token, { displayName: "Shaun" });
    for (const value of [["Shaun"], { a: 1 }, 42, true, null]) {
      const { status, body } = await patch(token, { displayName: value, avatar: "cat" });
      assert.equal(status, 400, JSON.stringify(value));
      assert.match(body.message, /text/);
    }
    const after = await me(token);
    assert.equal(after.displayName, "Shaun");
    assert.equal(after.avatar ?? "", "");
  });
});

describe("demo accounts", () => {
  it("can set one, since nobody else sees it (ADR 0006 keeps profile settings editable)", async () => {
    const { token } = await makeUser({ isDemo: true });
    const { status, body } = await patch(token, { displayName: "Visitor" });
    assert.equal(status, 200);
    assert.equal(body.displayName, "Visitor");
  });
});

describe("friends see usernames only", () => {
  const befriend = async (a, b) => {
    await User.updateOne({ _id: a._id }, { $push: { friends: b._id } });
    await User.updateOne({ _id: b._id }, { $push: { friends: a._id } });
  };

  it("search doesn't match a display name", async () => {
    const { token: aToken } = await makeUser();
    const { token: bToken } = await makeUser({ username: "kopi_lover" });
    await patch(bToken, { displayName: "Zebedee" });
    const { body } = await call("GET", "/api/friends/search?q=Zebedee", aToken);
    assert.deepEqual(body, []);
  });

  it("search, friends, requests and comparison never carry it", async () => {
    const { user: a, token: aToken } = await makeUser();
    const { user: b, token: bToken } = await makeUser({ username: "kopi_lover" });
    const { user: c, token: cToken } = await makeUser({ username: "teh_lover" });
    await patch(bToken, { displayName: "Zebedee" });
    await patch(cToken, { displayName: "Zebedee" });
    await befriend(a, b);
    await User.updateOne({ _id: a._id }, { $push: { friendRequests: c._id } });

    for (const path of [
      "/api/friends/search?q=lover",
      "/api/friends",
      "/api/friends/requests",
      "/api/friends/comparison",
    ]) {
      const { status, body } = await call("GET", path, aToken);
      assert.equal(status, 200, path);
      const text = JSON.stringify(body);
      assert.ok(!text.includes("Zebedee"), `${path} leaked a display name: ${text}`);
      assert.ok(!text.includes("displayName"), `${path} carries displayName: ${text}`);
    }
  });
});

describe("deleting the account", () => {
  it("leaves no display name behind", async () => {
    const { user, token } = await makeUser();
    await patch(token, { displayName: "Leaving Soon" });
    const { status } = await call("DELETE", "/api/auth/me", token);
    assert.equal(status, 200);
    assert.equal(await User.countDocuments({ _id: user._id }), 0);
    assert.equal(await User.countDocuments({ displayName: "Leaving Soon" }), 0);
  });
});
