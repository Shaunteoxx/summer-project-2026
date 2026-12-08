// Upload of a finished backup to Cloud Storage, against a fake fetch. Real
// Cloud Storage is never contacted.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { metadataToken, uploadObject } from "../lib/gcsUpload.js";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("metadataToken", () => {
  it("asks the metadata server for the job's own token", async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return json(200, { access_token: "tok-1", expires_in: 3599 });
    };
    assert.equal(await metadataToken(fetchImpl), "tok-1");
    assert.match(calls[0].url, /^http:\/\/metadata\.google\.internal\/computeMetadata\/v1\/instance\/service-accounts\/default\/token/);
    assert.equal(calls[0].init.headers["Metadata-Flavor"], "Google");
  });

  it("throws when the metadata server refuses", async () => {
    await assert.rejects(metadataToken(async () => json(404, {})), /token/i);
  });
});

describe("uploadObject", () => {
  const body = Buffer.from("gzipped-bytes");

  it("posts the bytes to the bucket with the bearer token and a url-encoded name", async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return json(200, { name: "backup-2026-12-08.json.gz", bucket: "b", size: String(body.length) });
    };
    const res = await uploadObject({ bucket: "b", name: "dir/backup 1.json.gz", body, token: "tok", fetchImpl });
    assert.equal(res.size, body.length);
    const u = new URL(calls[0].url);
    assert.equal(u.origin + u.pathname, "https://storage.googleapis.com/upload/storage/v1/b/b/o");
    assert.equal(u.searchParams.get("uploadType"), "media");
    assert.equal(u.searchParams.get("name"), "dir/backup 1.json.gz");
    // Create-only: an existing object of that name is refused, never replaced.
    assert.equal(u.searchParams.get("ifGenerationMatch"), "0");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.headers.Authorization, "Bearer tok");
    assert.equal(calls[0].init.headers["Content-Type"], "application/gzip");
    assert.deepEqual(Buffer.from(calls[0].init.body), body);
  });

  it("throws on a non-2xx answer, naming the status", async () => {
    await assert.rejects(
      uploadObject({ bucket: "b", name: "x", body, token: "t", fetchImpl: async () => json(403, { error: { message: "denied" } }) }),
      /403.*denied/
    );
  });

  it("says the object already exists on a 412 precondition failure", async () => {
    await assert.rejects(
      uploadObject({ bucket: "b", name: "x.gz", body, token: "t", fetchImpl: async () => json(412, { error: { message: "Precondition Failed" } }) }),
      /gs:\/\/b\/x\.gz already exists.*not overwritten/i
    );
  });

  it("throws when the stored size differs from what was sent", async () => {
    await assert.rejects(
      uploadObject({ bucket: "b", name: "x", body, token: "t", fetchImpl: async () => json(200, { size: "3" }) }),
      /size/i
    );
  });

  it("throws when the network call itself fails", async () => {
    await assert.rejects(
      uploadObject({ bucket: "b", name: "x", body, token: "t", fetchImpl: async () => { throw new Error("ECONNRESET"); } }),
      /ECONNRESET/
    );
  });
});
