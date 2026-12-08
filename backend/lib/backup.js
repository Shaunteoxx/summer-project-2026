import { createGunzip, createGzip } from "node:zlib";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import mongoose from "mongoose";

// Whole-database backup as one gzipped file of Extended JSON, one document per
// line, so neither side holds a collection in memory. Extended JSON (not plain
// JSON) is what keeps ObjectIds and Dates as themselves.
//
//   {"backup":1,"exportedAt":"…","collections":{"users":12,…}}   header (information only)
//   {"c":"users","d":{…}}                                          one per document
//   {"end":true,"documents":N,"collections":{"users":12,…}}       footer
//
// The footer is how a file cut short is told from a finished one, and its counts
// are what was actually streamed. The header's are taken before reading starts,
// so on a live database they can differ by a document; they are never checked. Collections
// are listed from the database at run time, so a new one is included without a
// code change. Indexes are not stored: the app's models build theirs on start.
//
// Both functions take a native driver `Db` (mongoose.connection.db), and the
// export a writable destination, so neither knows about Cloud Storage.

const { EJSON } = mongoose.mongo.BSON;
const FORMAT = 1;
const BATCH = 1000;
const ejson = (value) => EJSON.stringify(value, { relaxed: false });

const userCollections = async (db) =>
  (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((name) => !name.startsWith("system."))
    .sort();

/**
 * `backup-YYYY-MM-DDTHHMMSSZ.json.gz`, date and time in UTC. The time is there
 * because 03:00 Singapore is 19:00 UTC: a date-only name made a manual run and
 * the nightly one share an object. Names sort by time.
 */
export const backupFileName = (date = new Date()) => {
  const iso = date.toISOString(); // 2026-12-08T19:00:00.000Z
  return `backup-${iso.slice(0, 10)}T${iso.slice(11, 19).replace(/:/g, "")}Z.json.gz`;
};

/**
 * Write every collection of `db` to `dest` (any Writable) as a gzipped export.
 * Resolves once `dest` has finished, with `{ collections: {name: count}, documents }`.
 */
export async function exportDatabase(db, dest, now = new Date()) {
  const names = await userCollections(db);
  const counts = {};
  let documents = 0;

  async function* lines() {
    const header = { backup: FORMAT, exportedAt: now.toISOString(), collections: {} };
    for (const name of names) header.collections[name] = await db.collection(name).countDocuments();
    yield `${ejson(header)}\n`;
    for (const name of names) {
      counts[name] = 0;
      for await (const doc of db.collection(name).find()) {
        counts[name] += 1;
        documents += 1;
        yield `${ejson({ c: name, d: doc })}\n`;
      }
    }
    yield `${ejson({ end: true, documents, collections: counts })}\n`;
  }

  await pipeline(lines, createGzip(), dest);
  return { collections: counts, documents };
}

const fail = (message) => Object.assign(new Error(message), { backup: true });

/**
 * Yield each document row of one gzipped export, returning `{ header, footer }`.
 * Throws on anything that is not a complete export: not gzip, cut short, bad
 * JSON, no header, no footer.
 */
async function* readExport(open) {
  const gunzip = createGunzip();
  const input = open();
  let streamError = null;
  const remember = (err) => {
    streamError ??= err;
  };
  gunzip.on("error", remember);
  input.on("error", remember);
  input.pipe(gunzip);
  const rl = createInterface({ input: gunzip, crlfDelay: Infinity });
  let header = null;
  let footer = null;
  let n = 0;
  try {
    for await (const line of rl) {
      if (!line) continue;
      n += 1;
      let row;
      try {
        row = EJSON.parse(line, { relaxed: false });
      } catch {
        throw fail("Not a backup file: a line is not valid JSON");
      }
      if (n === 1) {
        if (Number(row?.backup) !== FORMAT || typeof row.collections !== "object") {
          throw fail("Not a backup file: missing header");
        }
        header = { ...row, collections: Object.fromEntries(Object.entries(row.collections).map(([k, v]) => [k, Number(v)])) };
      } else if (row?.end === true) {
        footer = {
          documents: Number(row.documents),
          collections: Object.fromEntries(Object.entries(row.collections ?? {}).map(([k, v]) => [k, Number(v)])),
        };
      } else if (footer) {
        throw fail("Not a backup file: data after the end marker");
      } else if (typeof row?.c === "string" && row.d && typeof row.d === "object") {
        yield row;
      } else {
        throw fail("Not a backup file: unrecognised line");
      }
    }
    if (streamError) throw streamError;
  } catch (err) {
    const error = streamError ?? err;
    if (error.backup) throw error;
    if (error.code === "Z_BUF_ERROR" || error.code === "ERR_STREAM_PREMATURE_CLOSE") {
      throw fail("Backup is truncated or incomplete");
    }
    if (String(error.code ?? "").startsWith("Z_")) throw fail("Not a gzip backup file, or it is corrupt");
    throw error;
  } finally {
    rl.close();
    input.destroy();
  }
  if (!header) throw fail("Backup is empty: no header");
  if (!footer) throw fail("Backup is truncated or incomplete: no end marker");
  return { header, footer };
}

/** Read the whole export without keeping it, checking it is complete. */
async function verifyExport(open) {
  const it = readExport(open);
  const seen = {};
  for (;;) {
    const { value, done } = await it.next();
    if (!done) {
      seen[value.c] = (seen[value.c] ?? 0) + 1;
      continue;
    }
    const { footer } = value;
    const total = Object.values(seen).reduce((a, b) => a + b, 0);
    if (total !== footer.documents) throw fail("Backup is truncated or incomplete: document count differs");
    for (const [name, count] of Object.entries(footer.collections)) {
      if ((seen[name] ?? 0) !== count) {
        throw fail(`Backup is incomplete: ${name} has ${seen[name] ?? 0} of ${count} documents`);
      }
    }
    if (total === 0) throw fail("Backup is empty: it holds no documents");
    return footer;
  }
}

/**
 * Read an export into `db`, which must hold no documents. `open` returns a fresh
 * Readable of the gzipped bytes each time it is called: the file is read twice,
 * once to check it is whole (nothing written), once to insert.
 * Resolves with `{ collections: {name: count}, documents }`.
 */
export async function restoreDatabase(db, open) {
  for (const name of await userCollections(db)) {
    if ((await db.collection(name).countDocuments({}, { limit: 1 })) > 0) {
      throw fail(`Refusing to restore: the target database is not empty (${name} has documents)`);
    }
  }
  const { collections: streamed } = await verifyExport(open);

  const counts = {};
  const pending = new Map();
  const flush = async (name) => {
    const batch = pending.get(name);
    if (!batch?.length) return;
    pending.set(name, []);
    await db.collection(name).insertMany(batch, { ordered: true });
  };
  for await (const row of readExport(open)) {
    counts[row.c] = (counts[row.c] ?? 0) + 1;
    if (!pending.has(row.c)) pending.set(row.c, []);
    pending.get(row.c).push(row.d);
    if (pending.get(row.c).length >= BATCH) await flush(row.c);
  }
  for (const name of pending.keys()) await flush(name);
  for (const name of Object.keys(streamed)) counts[name] ??= 0;
  return { collections: counts, documents: Object.values(counts).reduce((a, b) => a + b, 0) };
}
