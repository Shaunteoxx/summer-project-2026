// Black-box API tests: demo expiry, eviction at the cap, and the sample data.
// Expectations come from the README (Demo, API table, DEMO_MAX_LIVE), ADR 0006,
// ADR 0007 and the 24-hour token rule (ticket 29).
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { boot } from "./_harness.js";

const CAP = 3;
const HOUR = 60 * 60 * 1000;
const TTL = 24 * HOUR;
const START = Date.parse("2026-03-10T04:00:00.000Z");

let api;
let clock = START;
const at = (ms) => api.setNow(new Date(ms).toISOString());

before(async () => {
  process.env.DEMO_MAX_LIVE = String(CAP);
  api = await boot("bbdemo", { now: new Date(START).toISOString() });
});
after(async () => { await api.stop(); });

// Each test starts on an empty database, two days after the last one, which is
// also past the window of the per-IP limit on starting demos.
beforeEach(async () => {
  await api.wipe();
  clock += 2 * TTL;
  at(clock);
});

// A demo as a visitor gets one. `born` is when its 24 hours start.
const startDemo = async () => {
  const born = Date.now();
  const r = await api.call("/api/auth/demo", null, "POST");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const token = r.body.token;
  const me = await api.call("/api/auth/me", token);
  assert.equal(me.status, 200);
  return { token, id: me.body.id, born };
};
// Demos a minute apart, so "oldest" is never a tie.
const startDemos = async (n) => {
  const demos = [];
  for (let i = 0; i < n; i += 1) {
    demos.push(await startDemo());
    at(Date.now() + 60_000);
  }
  return demos;
};
const status = async (token) => (await api.call("/api/auth/me", token)).status;
const entries = async (token) => (await api.call("/api/transactions?start=2020-01-01&end=2035-12-31", token)).body;
const sample = (token, body) => api.call("/api/auth/demo/sample", token, "POST", body);

// Every document, in any collection, that mentions this id.
const traces = async (id) => {
  const found = [];
  for (const { name } of await mongoose.connection.db.listCollections().toArray()) {
    const docs = await mongoose.connection.db.collection(name).find().toArray();
    for (const doc of docs) if (JSON.stringify(doc).includes(id)) found.push(name);
  }
  return found.sort();
};

// A demo with something in every place it can write to.
const furnish = async ({ token }) => {
  const made = async (path, body, method = "POST") => {
    const r = await api.call(path, token, method, body);
    assert.ok(r.status < 300, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  await made("/api/auth/accounts", { name: "One", color: "#aabbcc" });
  await made("/api/auth/accounts", { name: "Two", color: "#aabbcc" });
  const accounts = (await api.call("/api/auth/me", token)).body.accounts;
  const [from, to] = accounts.map((a) => a._id ?? a.id);
  const date = api.today();
  await made("/api/transfers", { from, to, amount: 5, date });
  assert.equal((await api.expense(token, date, 7)).status, 201);
  await made("/api/auth/recurring", {
    description: "Rent", amount: 500, type: "expense", category: "Shopping",
    frequency: "monthly", dayOfMonth: 15, startKey: date,
  });
  await made("/api/period/mode", { mode: "days" }, "PUT");
  await made("/api/period", { start: date, length: 7, today: date });
  await made("/api/period/term", { start: date, months: 2, today: date });
};

describe("a demo lasts 24 hours", () => {
  it("still works one millisecond before the limit", async () => {
    const demo = await startDemo();
    at(demo.born + TTL - 1);
    assert.equal(await status(demo.token), 200);
  });

  it("is refused at the limit and just past it, with no sweep run", async () => {
    const demo = await startDemo();
    for (const past of [0, 1, 1000]) {
      at(demo.born + TTL + past);
      assert.equal(await status(demo.token), 401, `+${past}ms`);
    }
  });

  it("cannot be refreshed, written to or reseeded once expired", async () => {
    const demo = await startDemo();
    at(demo.born + TTL + 1);
    assert.equal((await api.call("/api/auth/refresh", demo.token, "POST")).status, 401);
    assert.equal((await api.expense(demo.token, api.today(), 3)).status, 401);
    assert.equal((await sample(demo.token, { replace: true })).status, 401);
  });

  it("is not extended by refreshing the token", async () => {
    const demo = await startDemo();
    at(demo.born + TTL - HOUR);
    const r = await api.call("/api/auth/refresh", demo.token, "POST");
    assert.equal(r.status, 200);
    at(demo.born + TTL + 1);
    assert.equal(await status(r.body.token), 401);
    assert.equal((await api.call("/api/auth/refresh", r.body.token, "POST")).status, 401);
  });

  it("does not expire real accounts", async () => {
    const real = await api.makeUser();
    at(Date.now() + TTL + HOUR);
    assert.equal(await status(real.token), 200);
  });
});

describe("expired demos are swept", () => {
  it("removes everything an expired demo owned when the next one starts", async () => {
    const old = await startDemo();
    await furnish(old);
    assert.ok((await traces(old.id)).length > 1);
    at(old.born + TTL + 1);
    await startDemo();
    assert.deepEqual(await traces(old.id), []);
  });

  it("leaves a demo that has not expired, and every real account, alone", async () => {
    const real = await api.makeUser();
    assert.equal((await api.expense(real.token, api.today(), 4)).status, 201);
    const old = await startDemo();
    at(old.born + HOUR);
    const young = await startDemo();
    await furnish(young);
    const before = await traces(young.id);
    at(old.born + TTL + 1);
    await startDemo();
    assert.equal(await api.models.User.countDocuments({ _id: old.id }), 0);
    assert.equal(await status(young.token), 200);
    assert.deepEqual(await traces(young.id), before);
    assert.equal(await status(real.token), 200);
    assert.equal((await entries(real.token)).length, 1);
  });
});

describe("a full demo pool evicts the oldest (ADR 0007)", () => {
  it("evicts nobody while the pool has room", async () => {
    const demos = await startDemos(CAP);
    for (const d of demos) assert.equal(await status(d.token), 200);
  });

  it("gives the newcomer a demo and retires the oldest, in order", async () => {
    const [a, b, c] = await startDemos(CAP);
    const [d] = await startDemos(1);
    assert.deepEqual(
      await Promise.all([a, b, c, d].map((x) => status(x.token))),
      [401, 200, 200, 200],
    );
    const [e] = await startDemos(1);
    assert.deepEqual(
      await Promise.all([b, c, d, e].map((x) => status(x.token))),
      [401, 200, 200, 200],
    );
    assert.equal(await api.models.User.countDocuments({ isDemo: true }), CAP);
  });

  it("goes by when a demo started, not by when it was last used", async () => {
    const [a, b, c] = await startDemos(CAP);
    assert.equal((await api.call("/api/auth/refresh", a.token, "POST")).status, 200);
    assert.equal((await api.expense(a.token, api.today(), 2)).status, 201);
    await startDemos(1);
    assert.deepEqual(await Promise.all([a, b, c].map((x) => status(x.token))), [401, 200, 200]);
  });

  it("brings an over-full pool back down to the cap", async () => {
    const extra = [];
    for (let i = 0; i < CAP + 3; i += 1) {
      extra.push(await api.makeUser({ isDemo: true, demoExpiresAt: new Date(Date.now() + TTL / 2 + i * 1000) }));
    }
    const fresh = await startDemo();
    assert.equal(await api.models.User.countDocuments({ isDemo: true }), CAP);
    assert.equal(await status(fresh.token), 200);
    assert.deepEqual(
      await Promise.all(extra.map((x) => status(x.token))),
      [401, 401, 401, 401, 200, 200],
    );
  });

  it("does not count real accounts against the cap or evict them", async () => {
    const reals = [];
    for (let i = 0; i < CAP + 1; i += 1) reals.push(await api.makeUser());
    const demos = await startDemos(CAP);
    for (const x of [...reals, ...demos]) assert.equal(await status(x.token), 200);
  });

  it("removes everything the evicted demo owned and nothing of anyone else's", async () => {
    const real = await api.makeUser();
    assert.equal((await api.expense(real.token, api.today(), 4)).status, 201);
    const friend = await api.makeUser({ friends: [real.user._id] });
    const [oldest, survivor] = await startDemos(2);
    await furnish(oldest);
    await furnish(survivor);
    await startDemos(1);
    // Links left from before Friends closed to demos (ADR 0006).
    await api.models.User.updateOne(
      { _id: real.user._id },
      { friends: [friend.user._id, oldest.id], friendRequests: [oldest.id] },
    );
    const survivorBefore = await traces(survivor.id);

    await startDemos(1);

    assert.equal(await status(oldest.token), 401);
    assert.deepEqual(await traces(oldest.id), []);
    assert.deepEqual(await traces(survivor.id), survivorBefore);
    const kept = await api.models.User.findById(real.id).lean();
    assert.deepEqual(kept.friends.map(String), [friend.id]);
    assert.deepEqual(kept.friendRequests, []);
    assert.equal((await entries(real.token)).length, 1);
  });

  it("holds the cap when many visitors arrive at once", async () => {
    await startDemos(CAP);
    const started = await Promise.all(
      Array.from({ length: CAP * 4 }, () => api.call("/api/auth/demo", null, "POST")),
    );
    for (const r of started) assert.equal(r.status, 200);
    const live = await api.models.User.countDocuments({ isDemo: true });
    assert.ok(live <= CAP, `${live} demos live, cap ${CAP}`);
  });
});

// ADR 0007, amended 2026-11-28: a visitor whose sandbox was retired to make
// room is told the demo was full, not just signed out.
describe("a retired demo says why it ended", () => {
  const me = (token) => api.call("/api/auth/me", token);

  it("tells the oldest visitor the demo was full", async () => {
    const [oldest] = await startDemos(CAP);
    await startDemos(1);
    const r = await me(oldest.token);
    assert.equal(r.status, 401);
    assert.equal(r.body.reason, "demo-full");
  });

  it("tells a newcomer retired in a burst the same", async () => {
    await startDemos(CAP);
    const started = await Promise.all(
      Array.from({ length: CAP * 4 }, () => api.call("/api/auth/demo", null, "POST")),
    );
    const answers = await Promise.all(started.map((r) => me(r.body.token)));
    const ended = answers.filter((r) => r.status !== 200);
    assert.ok(ended.length >= CAP * 3, `${ended.length} ended`);
    for (const r of ended) assert.deepEqual([r.status, r.body.reason], [401, "demo-full"]);
  });

  it("keeps the expired demo's own message", async () => {
    const demo = await startDemo();
    at(demo.born + TTL + 1);
    const r = await me(demo.token);
    assert.equal(r.status, 401);
    assert.equal(r.body.message, "Demo expired, please start a new one");
    assert.equal(r.body.reason, undefined);
  });

  it("says nothing of the kind once the visitor signs out", async () => {
    const demo = await startDemo();
    assert.equal((await api.call("/api/auth/logout", demo.token, "POST")).status < 300, true);
    const r = await me(demo.token);
    assert.equal(r.status, 401);
    assert.equal(r.body.reason, undefined);
  });

  it("leaves no trace of the retired demo's id behind", async () => {
    const [oldest] = await startDemos(CAP);
    await startDemos(1);
    assert.deepEqual(await traces(oldest.id), []);
  });
});

describe("loading the demo sample data", () => {
  it("starts empty and fills on request", async () => {
    const { token } = await startDemo();
    assert.deepEqual(await entries(token), []);
    const r = await sample(token, {});
    assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.body)}`);
    assert.ok((await entries(token)).length > 0);
  });

  it("refuses to replace existing entries without replace: true", async () => {
    const { token } = await startDemo();
    assert.equal((await api.expense(token, api.today(), 7, { description: "mine" })).status, 201);
    const before = await entries(token);
    for (const body of [undefined, {}, { replace: false }]) {
      const r = await sample(token, body);
      assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(body)} → ${r.status}`);
      assert.deepEqual(await entries(token), before, JSON.stringify(body));
    }
  });

  it("does not take a non-true value as permission to replace", async () => {
    const { token } = await startDemo();
    assert.equal((await api.expense(token, api.today(), 7, { description: "mine" })).status, 201);
    const before = await entries(token);
    for (const replace of ["false", "no", 0, null, "", [], {}]) {
      const r = await sample(token, { replace });
      assert.ok(r.status < 500, `${JSON.stringify(replace)} → ${r.status}`);
      assert.deepEqual(await entries(token), before, JSON.stringify(replace));
    }
  });

  it("refuses a second load without replace: true", async () => {
    const { token } = await startDemo();
    await sample(token, {});
    const before = await entries(token);
    const r = await sample(token, {});
    assert.ok(r.status >= 400 && r.status < 500, String(r.status));
    assert.deepEqual(await entries(token), before);
  });

  it("loads the sample once when asked twice at the same moment", async () => {
    const [one, two] = await startDemos(2);
    await sample(one.token, {});
    await Promise.all([sample(two.token, {}), sample(two.token, {})]);
    assert.equal((await entries(two.token)).length, (await entries(one.token)).length);
  });

  it("refuses a load while another is under way, and loads once it has finished", async () => {
    const { token, id } = await startDemo();
    await api.models.User.updateOne({ _id: id }, { demoSampleLockedAt: new Date() });
    const busy = await sample(token, { replace: true });
    assert.equal(busy.status, 409);
    assert.deepEqual(await entries(token), []);
    await api.models.User.updateOne({ _id: id }, { $unset: { demoSampleLockedAt: 1 } });
    assert.equal((await sample(token, {})).status, 200);
    assert.ok((await entries(token)).length > 0);
  });

  it("is not left unable to load by a load that died part way", async () => {
    const { token, id } = await startDemo();
    // A load that never finished, from long enough ago that it isn't running.
    await api.models.User.updateOne({ _id: id }, { demoSampleLockedAt: new Date(Date.now() - 10 * 60_000) });
    const r = await sample(token, {});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok((await entries(token)).length > 0);
    assert.equal((await sample(token, {})).status, 409, "a finished load releases its claim but still counts");
  });

  it("overwrites existing entries with replace: true", async () => {
    const { token } = await startDemo();
    await sample(token, {});
    const size = (await entries(token)).length;
    assert.equal((await api.expense(token, api.today(), 7, { description: "mine" })).status, 201);
    const r = await sample(token, { replace: true });
    assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.body)}`);
    const after = await entries(token);
    assert.ok(!after.some((t) => t.description === "mine"));
    assert.equal(after.length, size);
  });

  it("replaces only the caller's entries", async () => {
    const real = await api.makeUser();
    assert.equal((await api.expense(real.token, api.today(), 4)).status, 201);
    const [one, two] = await startDemos(2);
    assert.equal((await api.expense(two.token, api.today(), 9)).status, 201);
    assert.ok((await sample(one.token, { replace: true })).status < 300);
    assert.equal((await entries(real.token)).length, 1);
    assert.equal((await entries(two.token)).length, 1);
  });

  it("is only for demo sandboxes: a real account is refused and keeps its data", async () => {
    const real = await api.makeUser();
    assert.equal((await api.expense(real.token, api.today(), 4)).status, 201);
    const before = await entries(real.token);
    for (const body of [{}, { replace: true }]) {
      const r = await sample(real.token, body);
      assert.ok(r.status >= 400 && r.status < 500, String(r.status));
      assert.deepEqual(await entries(real.token), before);
    }
    const empty = await api.makeUser();
    const r = await sample(empty.token, {});
    assert.ok(r.status >= 400 && r.status < 500, String(r.status));
    assert.deepEqual(await entries(empty.token), []);
  });
});
