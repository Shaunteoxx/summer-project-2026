import "dotenv/config";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { metadataToken, uploadObject } from "../lib/gcsUpload.js";
import { backupFileName, exportDatabase, restoreDatabase } from "../lib/backup.js";

// CLI for lib/backup.js. The nightly job runs `export`; the restore drill runs
// `restore`. Neither touches any database but the one it is pointed at.
//   node scripts/backup.js export [--out=DIR_OR_FILE] [--uri=MONGO_URI]
//       writes backup-YYYY-MM-DDTHHMMSSZ.json.gz (UTC date and time) into DIR (default ./backups)
//   node scripts/backup.js export --bucket=NAME [--uri=MONGO_URI]
//       (or BACKUP_BUCKET=NAME) exports to a temp file, uploads it to that
//       Cloud Storage bucket as the dated name using the job's own token, then
//       deletes the temp file. Any failure exits 1, so the Cloud Run job fails.
//   node scripts/backup.js restore FILE [--uri=MONGO_URI]
//       reads FILE into the database, which must be empty
// --uri defaults to MONGO_URI. Restore refuses a database that holds data.
const [command, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(
  rest
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [key, ...value] = a.replace(/^--/, "").split("=");
      return [key, value.length ? value.join("=") : true];
    })
);
const positional = rest.filter((a) => !a.startsWith("--"));

const usage = () => {
  console.error("Usage: backup.js export [--out=DIR_OR_FILE] [--uri=…] | backup.js restore FILE [--uri=…]");
  process.exit(2);
};
if (!["export", "restore"].includes(command)) usage();
if (command === "restore" && positional.length !== 1) usage();

const uri = typeof args.uri === "string" ? args.uri : process.env.MONGO_URI;
if (!uri) {
  console.error("No database: pass --uri=… or set MONGO_URI");
  process.exit(2);
}

let code = 0;
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;

  if (command === "export") {
    const bucket = typeof args.bucket === "string" ? args.bucket : process.env.BACKUP_BUCKET;
    const tempDir = bucket ? await mkdtemp(path.join(os.tmpdir(), "backup-")) : null;
    const out = tempDir ?? (typeof args.out === "string" ? args.out : "backups");
    const isFile = /\.gz$/.test(out);
    const file = isFile ? out : path.join(out, backupFileName());
    await mkdir(path.dirname(file), { recursive: true });
    // Written beside the final name and renamed, so a failed run never leaves
    // a partial file that looks like a backup.
    const partial = `${file}.partial`;
    try {
      const report = await exportDatabase(db, createWriteStream(partial));
      await rename(partial, file);
      console.log(`Exported ${report.documents} documents from ${Object.keys(report.collections).length} collections to ${file} (${(await stat(file)).size} bytes)`);
      console.dir(report.collections);
      if (bucket) {
        const name = path.basename(file);
        await uploadObject({ bucket, name, body: await readFile(file), token: await metadataToken() });
        console.log(`Uploaded gs://${bucket}/${name}`);
      }
    } catch (err) {
      await rm(partial, { force: true });
      throw err;
    } finally {
      if (tempDir) await rm(tempDir, { recursive: true, force: true });
    }
  } else {
    const file = positional[0];
    await stat(file);
    const report = await restoreDatabase(db, () => createReadStream(file));
    console.log(`Restored ${report.documents} documents into ${Object.keys(report.collections).length} collections`);
    console.dir(report.collections);
  }
} catch (err) {
  console.error(`${command} failed: ${err.message}`);
  code = 1;
} finally {
  await mongoose.disconnect();
}
process.exit(code);
