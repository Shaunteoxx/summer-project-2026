// Backup export and restore. Driven from outside: seed a database, export it
// to bytes, restore into another database, and compare what is in it.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import http from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { promisify } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

const run = promisify(execFile);
const { EJSON } = mongoose.mongo.BSON;

let mongo;
let client;
let src;
let dst;
let models;
let exportDatabase;
let restoreDatabase;
let backupFileName;

const sink = () => {
  const chunks = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      chunks.push(chunk);
      done();
    },
  });
  return { stream, bytes: () => Buffer.concat(chunks) };
};
const exportToBytes = async (db) => {
  const out = sink();
  await exportDatabase(db, out.stream);
  return out.bytes();
};
const source = (bytes) => () => Readable.from([bytes]);

/** Every collection's documents, in a canonical form that keeps BSON types. */
const dump = async (db) => {
  const out = {};
  for (const { name } of await db.listCollections().toArray()) {
    const docs = await db.collection(name).find().sort({ _id: 1 }).toArray();
    out[name] = EJSON.stringify(docs, { relaxed: false });
  }
  return out;
};
const countAll = async (db) => {
  let n = 0;
  for (const { name } of await db.listCollections().toArray()) {
    n += await db.collection(name).countDocuments();
  }
  return n;
};

const seed = async () => {
  const { User, Transaction, Transfer, BudgetPeriod, BudgetTerm, MonthlySummary, PushSubscription, RetiredDemo } =
    models;
  const friend = await User.create({ googleId: "g-friend", username: "friend", email: "friend@example.com" });
  const user = await User.create({
    googleId: "g-1",
    username: "alice",
    email: "alice@example.com",
    friends: [friend._id],
    accounts: [
      { name: "Cash", color: "#111111" },
      { name: "Bank", color: "#222222", archived: true },
    ],
    savingsByMonth: { "2026-09": 100, "2026-10": 50.5 },
    restoredDays: ["2026-09-01", "2026-09-02"],
    customCategories: [{ name: "Pets", type: "expense", color: "#333333" }],
    recurring: [
      {
        description: "Rent",
        amount: 500,
        type: "expense",
        category: "Bills",
        frequency: "monthly",
        dayOfMonth: 1,
        startKey: "2026-09-01",
      },
    ],
  });
  const [cash, bank] = user.accounts;
  await Transaction.create({
    userId: user._id,
    description: "Lunch",
    amount: 4.5,
    type: "expense",
    category: "F & B",
    date: new Date("2026-09-16T00:00:00.000Z"),
    month: 8,
    year: 2026,
    accountId: cash._id,
  });
  await Transfer.create({ userId: user._id, from: cash._id, to: bank._id, amount: 20, date: new Date("2026-09-17T00:00:00Z") });
  await BudgetPeriod.create({ userId: user._id, start: "2026-09-01", end: "2026-09-14", length: 14 });
  await BudgetTerm.create({ userId: user._id, start: "2026-09-01", end: "2026-12-31", months: 4 });
  await MonthlySummary.create({ userId: user._id, month: 8, year: 2026, totalIncome: 100, totalExpenses: 4.5 });
  await PushSubscription.create({
    userId: user._id,
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh: "p", auth: "a" },
    types: { dailyReminder: true, morningBudget: false },
    lastSuccessAt: new Date("2026-09-18T01:02:03.456Z"),
  });
  await RetiredDemo.create({ key: "k", expiresAt: new Date("2026-12-31T00:00:00Z") });
  return user;
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("bsrc"));
  src = mongoose.connection.db;
  client = new mongoose.mongo.MongoClient(mongo.getUri());
  await client.connect();
  dst = client.db("bdst");
  models = {
    User: (await import("../models/User.js")).default,
    Transaction: (await import("../models/Transaction.js")).default,
    Transfer: (await import("../models/Transfer.js")).default,
    BudgetPeriod: (await import("../models/BudgetPeriod.js")).default,
    BudgetTerm: (await import("../models/BudgetTerm.js")).default,
    MonthlySummary: (await import("../models/MonthlySummary.js")).default,
    PushSubscription: (await import("../models/PushSubscription.js")).default,
    RetiredDemo: (await import("../models/RetiredDemo.js")).default,
  };
  ({ exportDatabase, restoreDatabase, backupFileName } = await import("../lib/backup.js"));
});

after(async () => {
  await client.close();
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  await src.dropDatabase();
  await dst.dropDatabase();
});

describe("backup round trip", () => {
  it("restores documents from every model identically", async () => {
    await seed();
    const bytes = await exportToBytes(src);
    await restoreDatabase(dst, source(bytes));

    const before = await dump(src);
    assert.equal(Object.keys(before).length >= 8, true);
    assert.deepEqual(await dump(dst), before);
  });

  it("brings ObjectIds, Dates and nested arrays back as the same types", async () => {
    const user = await seed();
    await restoreDatabase(dst, source(await exportToBytes(src)));

    const back = await dst.collection("users").findOne({ username: "alice" });
    assert.ok(back._id instanceof mongoose.mongo.ObjectId);
    assert.equal(back._id.toString(), user._id.toString());
    assert.ok(back.createdAt instanceof Date);
    assert.ok(back.accounts[0]._id instanceof mongoose.mongo.ObjectId);
    assert.equal(back.accounts[1].archived, true);
    assert.equal(back.recurring[0].startKey, "2026-09-01");
    const push = await dst.collection("pushsubscriptions").findOne();
    assert.equal(push.lastSuccessAt.toISOString(), "2026-09-18T01:02:03.456Z");
  });

  it("backs up a collection that exists only in the test", async () => {
    await seed();
    await src.collection("brand_new_things").insertMany([
      { _id: new mongoose.mongo.ObjectId(), when: new Date("2027-01-01T00:00:00Z"), nested: [[1, 2], [{ a: 3 }]] },
      { _id: new mongoose.mongo.ObjectId(), when: new Date("2027-01-02T00:00:00Z"), nested: [] },
    ]);
    await restoreDatabase(dst, source(await exportToBytes(src)));
    assert.equal(await dst.collection("brand_new_things").countDocuments(), 2);
    assert.deepEqual(await dump(dst), await dump(src));
  });

  it("round-trips more documents than one insert batch", async () => {
    const docs = Array.from({ length: 2500 }, (_, i) => ({ n: i, at: new Date(1e12 + i) }));
    await src.collection("many").insertMany(docs);
    await restoreDatabase(dst, source(await exportToBytes(src)));
    assert.equal(await dst.collection("many").countDocuments(), 2500);
    assert.deepEqual(await dump(dst), await dump(src));
  });

  it("restores a backup taken while documents are being added and removed", async () => {
    await seed();
    // A live database: once the header has counted a collection, a document
    // arrives in one and the whole of another is deleted, before either is read.
    const live = {
      listCollections: (...a) => src.listCollections(...a),
      collection: (name) => {
        const real = src.collection(name);
        return {
          find: (...a) => real.find(...a),
          countDocuments: async (...a) => {
            const n = await real.countDocuments(...a);
            if (name === "transactions") await real.insertOne({ description: "late" });
            if (name === "transfers") await real.deleteMany({});
            return n;
          },
        };
      },
    };
    const out = sink();
    await exportDatabase(live, out.stream);
    const report = await restoreDatabase(dst, source(out.bytes()));

    assert.equal(report.collections.transactions, 2);
    assert.equal(await dst.collection("transactions").countDocuments(), 2);
    assert.equal(await dst.collection("transfers").countDocuments(), 0);
  });

  it("writes real gzip, and reports what it exported", async () => {
    await seed();
    const out = sink();
    const report = await exportDatabase(src, out.stream);
    const bytes = out.bytes();
    assert.deepEqual([bytes[0], bytes[1]], [0x1f, 0x8b]);
    assert.equal(report.collections.users, 2);
    assert.equal(report.documents, await countAll(src));
  });
});

describe("restore refuses", () => {
  it("a target that already holds data, writing nothing", async () => {
    await seed();
    const bytes = await exportToBytes(src);
    await dst.collection("users").insertOne({ username: "already-here" });

    await assert.rejects(restoreDatabase(dst, source(bytes)), /not empty/i);
    assert.equal(await countAll(dst), 1);
    assert.equal((await dst.listCollections().toArray()).length, 1);
  });

  it("a truncated gzip, writing nothing", async () => {
    await seed();
    const bytes = await exportToBytes(src);
    const cut = bytes.subarray(0, Math.floor(bytes.length * 0.6));

    await assert.rejects(restoreDatabase(dst, source(cut)), /truncated|corrupt|incomplete/i);
    assert.equal(await countAll(dst), 0);
  });

  it("an export of an empty database, writing nothing", async () => {
    const bytes = await exportToBytes(src);
    await assert.rejects(restoreDatabase(dst, source(bytes)), /empty/i);
    assert.equal(await countAll(dst), 0);
  });

  it("bytes that are not a backup", async () => {
    await assert.rejects(restoreDatabase(dst, source(Buffer.from("hello"))), /not a gzip|not a backup|corrupt/i);
    await assert.rejects(
      restoreDatabase(dst, source(gzipSync(Buffer.from('{"x":1}\n')))),
      /not a backup/i
    );
    assert.equal(await countAll(dst), 0);
  });
});

describe("backupFileName", () => {
  it("carries the UTC date and time to the second", () => {
    assert.equal(backupFileName(new Date("2027-01-05T23:30:00Z")), "backup-2027-01-05T233000Z.json.gz");
    // 16:30Z on the 4th is already the 5th in Singapore; the name stays UTC.
    assert.equal(backupFileName(new Date("2027-01-04T16:30:07Z")), "backup-2027-01-04T163007Z.json.gz");
    assert.equal(backupFileName(new Date("2026-12-08T19:00:00.999Z")), "backup-2026-12-08T190000Z.json.gz");
  });

  it("differs for two runs on the same UTC day and sorts by time", () => {
    const nightly = backupFileName(new Date("2026-12-08T19:00:00Z"));
    const manual = backupFileName(new Date("2026-12-08T19:00:41Z"));
    const earlier = backupFileName(new Date("2026-12-08T03:15:00Z"));
    assert.notEqual(nightly, manual);
    assert.deepEqual([manual, nightly, earlier].sort(), [earlier, nightly, manual]);
    assert.ok(nightly.startsWith("backup-2026-12-08"));
  });
});

describe("command line", () => {
  it("exports to a dated file in a directory and restores it into an empty database", async () => {
    await seed();
    const dir = await mkdtemp(path.join(tmpdir(), "backup-cli-"));
    try {
      const script = path.resolve("scripts/backup.js");
      const env = { ...process.env, MONGO_URI: "" };
      await run("node", [script, "export", `--uri=${mongo.getUri("bsrc")}`, `--out=${dir}`], { env });
      const files = await readdir(dir);
      assert.equal(files.length, 1);
      assert.match(files[0], /^backup-\d{4}-\d{2}-\d{2}T\d{6}Z\.json\.gz$/);
      assert.ok((await readFile(path.join(dir, files[0]))).length > 0);

      await run("node", [script, "restore", path.join(dir, files[0]), `--uri=${mongo.getUri("bdst")}`], { env });
      assert.deepEqual(await dump(dst), await dump(src));

      // A second restore into the now-full database is refused, with a non-zero exit.
      await assert.rejects(
        run("node", [script, "restore", path.join(dir, files[0]), `--uri=${mongo.getUri("bdst")}`], { env }),
        (err) => err.code === 1 && /not empty/i.test(err.stderr)
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("command line upload to Cloud Storage", () => {
  // A local server stands in for both the metadata server and Cloud Storage.
  const fake = async (storageStatus) => {
    const uploads = [];
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        res.setHeader("content-type", "application/json");
        if (req.url.includes("/service-accounts/default/token")) {
          return res.end(JSON.stringify({ access_token: "fake-token", expires_in: 3599 }));
        }
        const body = Buffer.concat(chunks);
        uploads.push({ url: req.url, auth: req.headers.authorization, body });
        res.statusCode = storageStatus;
        res.end(JSON.stringify(storageStatus === 200 ? { size: String(body.length) } : { error: { message: "denied" } }));
      });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const host = `127.0.0.1:${server.address().port}`;
    return { uploads, host, close: () => new Promise((r) => server.close(r)) };
  };
  const envFor = (host) => ({
    ...process.env, MONGO_URI: "", GCE_METADATA_HOST: host, STORAGE_EMULATOR_HOST: `http://${host}`,
  });

  it("uploads a dated object to the bucket and leaves no local file behind", async () => {
    await seed();
    const f = await fake(200);
    try {
      const script = path.resolve("scripts/backup.js");
      const { stdout } = await run("node", [script, "export", `--uri=${mongo.getUri("bsrc")}`, "--bucket=my-bucket"], { env: envFor(f.host) });
      assert.equal(f.uploads.length, 1);
      const u = new URL(f.uploads[0].url, "http://x");
      assert.equal(u.pathname, "/upload/storage/v1/b/my-bucket/o");
      assert.match(u.searchParams.get("name"), /^backup-\d{4}-\d{2}-\d{2}T\d{6}Z\.json\.gz$/);
      assert.equal(f.uploads[0].auth, "Bearer fake-token");
      assert.equal(gunzipSync(f.uploads[0].body).subarray(0, 1).toString(), "{");
      assert.match(stdout, /gs:\/\/my-bucket\/backup-/);
    } finally {
      await f.close();
    }
  });

  it("exits non-zero when the upload is refused", async () => {
    await seed();
    const f = await fake(403);
    try {
      const script = path.resolve("scripts/backup.js");
      await assert.rejects(
        run("node", [script, "export", `--uri=${mongo.getUri("bsrc")}`, "--bucket=my-bucket"], { env: envFor(f.host) }),
        (err) => err.code === 1 && /403/.test(err.stderr)
      );
    } finally {
      await f.close();
    }
  });
});
