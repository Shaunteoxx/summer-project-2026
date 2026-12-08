// Upload one finished backup file to Cloud Storage over its JSON API, using the
// Cloud Run job's own service-account token from the metadata server. No SDK,
// no key file. `fetchImpl` is injectable so tests never reach Google.

// GCE_METADATA_HOST and STORAGE_EMULATOR_HOST are Google's own override
// variables; the CLI tests point them at a local fake.
const tokenUrl = () =>
  `http://${process.env.GCE_METADATA_HOST || "metadata.google.internal"}/computeMetadata/v1/instance/service-accounts/default/token`;
const storageBase = () => (process.env.STORAGE_EMULATOR_HOST || "https://storage.googleapis.com").replace(/\/$/, "");

export async function metadataToken(fetchImpl = fetch) {
  const res = await fetchImpl(tokenUrl(), { headers: { "Metadata-Flavor": "Google" } });
  if (!res.ok) throw new Error(`Could not get an access token from the metadata server (${res.status})`);
  const { access_token: token } = await res.json();
  if (!token) throw new Error("Metadata server returned no access token");
  return token;
}

// ifGenerationMatch=0 makes the upload create-only: an existing name fails with
// 412 instead of needing delete permission, which the job's account lacks on purpose.
export async function uploadObject({ bucket, name, body, token, fetchImpl = fetch }) {
  const url =
    `${storageBase()}/upload/storage/v1/b/${encodeURIComponent(bucket)}/o` +
    `?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(name)}`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/gzip" },
    body,
  });
  const text = await res.text();
  let info = {};
  try { info = JSON.parse(text); } catch { /* keep text for the error */ }
  if (res.status === 412) {
    throw new Error(`gs://${bucket}/${name} already exists; not overwritten`);
  }
  if (!res.ok) {
    throw new Error(`Upload to gs://${bucket}/${name} failed: ${res.status} ${info?.error?.message ?? text}`);
  }
  if (Number(info.size) !== body.length) {
    throw new Error(`Upload to gs://${bucket}/${name} stored size ${info.size}, sent ${body.length}`);
  }
  return { ...info, size: Number(info.size) };
}
