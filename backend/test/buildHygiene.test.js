// Security review (ticket 11): what a local image build or container may take
// from the checkout. Shaun's checkout holds .env backups beside .env, and a
// `docker build` or `gcloud run deploy --source backend` copies whatever the
// .dockerignore lets through into the image.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Whether Docker leaves `name` (a file at the context root) out, as its .dockerignore says. */
function ignored(dockerignore, name) {
  let result = false;
  for (const raw of dockerignore.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const negate = line.startsWith("!");
    const pattern = negate ? line.slice(1) : line;
    const re = new RegExp(
      `^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`
    );
    if (re.test(name)) result = !negate;
  }
  return result;
}

describe("image build context", () => {
  for (const context of ["../.dockerignore", "../../frontend/.dockerignore"]) {
    const rules = read(context);
    for (const name of [".env", ".env.bak-1788928509", ".env.production", ".env.local"]) {
      it(`${context} leaves out ${name}`, () => assert.equal(ignored(rules, name), true));
    }
    it(`${context} keeps .env.example`, () => assert.equal(ignored(rules, ".env.example"), false));
  }
});

describe("local docker-compose", () => {
  it("publishes MongoDB, which has no password, to this machine only", () => {
    const compose = read("../../docker-compose.yml");
    const mongo = compose.split(/\n {2}[a-z]/)[1];
    assert.match(mongo, /^ongo:/);
    const ports = [...mongo.matchAll(/^\s+- "([^"]+)"$/gm)]
      .map((m) => m[1])
      .filter((p) => p.includes("27017"));
    assert.ok(ports.length > 0);
    for (const port of ports) assert.match(port, /^127\.0\.0\.1:/);
  });
});
