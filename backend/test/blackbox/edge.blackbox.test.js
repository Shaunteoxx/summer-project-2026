// Black-box API tests: the rate limiter, security headers and cross-origin rules.
// Expectations come from the security review (CORS allows exactly CLIENT_URL and
// requests with no origin; helmet() defaults with x-powered-by off) and the
// documented limits: 300 requests per 15 minutes per IP, 30 demo starts per 15
// minutes per IP, 5 test notifications per hour per user.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./_harness.js";

const MINUTE = 60_000;
const WINDOW = 15 * MINUTE;
const HOUR = 60 * MINUTE;
const START = Date.parse("2026-03-10T04:00:00.000Z");
const CLIENT = "http://localhost:5173"; // CLIENT_URL in the harness

let api;
let clock = START;
const at = (ms) => api.setNow(new Date(ms).toISOString());

before(async () => {
  api = await boot("bbedge", { now: new Date(START).toISOString(), host: "127.0.0.1" });
});
after(async () => { await api.stop(); });

// Two hours on from the last test, so every limiter window has run out.
beforeEach(async () => {
  await api.wipe();
  clock += 2 * HOUR;
  at(clock);
});

// `n` requests, a few at a time, answered as a list of statuses.
const hit = async (n, send) => {
  const statuses = [];
  while (statuses.length < n) {
    const batch = Math.min(25, n - statuses.length);
    const answers = await Promise.all(Array.from({ length: batch }, send));
    statuses.push(...answers.map((r) => r.status));
  }
  return statuses;
};
const count = (statuses, status) => statuses.filter((s) => s === status).length;
const anonymous = (headers) => api.call("/api/transactions", null, "GET", undefined, headers);
const startDemo = () => api.call("/api/auth/demo", null, "POST");

describe("the API limit: 300 requests per 15 minutes per IP", () => {
  it("answers the 300th request and refuses the 301st with a 429", async () => {
    const { token } = await api.makeUser();
    const first = await hit(300, () => api.call("/api/transactions", token));
    assert.equal(count(first, 200), 300);
    const over = await api.call("/api/transactions", token);
    assert.equal(over.status, 429);
    assert.equal(typeof (over.body.message ?? over.body.raw), "string");
  });

  it("admits no more than 300 when they all arrive at once", async () => {
    const statuses = (await Promise.all(Array.from({ length: 330 }, () => anonymous()))).map((r) => r.status);
    assert.equal(count(statuses, 401), 300);
    assert.equal(count(statuses, 429), 30);
  });

  it("is shared by everyone on one IP, signed in or not", async () => {
    const one = await api.makeUser();
    const two = await api.makeUser();
    await hit(150, () => api.call("/api/transactions", one.token));
    await hit(150, () => anonymous());
    assert.equal((await api.call("/api/transactions", two.token)).status, 429);
  });

  it("does nothing with a request it refuses", async () => {
    const { token, id } = await api.makeUser();
    await hit(300, () => anonymous());
    assert.equal((await api.expense(token, api.today(), 5)).status, 429);
    assert.equal(await api.models.Transaction.countDocuments({ userId: id }), 0);
  });

  it("still refuses just before the window ends and answers again after it", async () => {
    const opened = Date.now();
    await hit(300, () => anonymous());
    at(opened + WINDOW - 1000);
    assert.equal((await anonymous()).status, 429);
    at(opened + WINDOW + 1000);
    assert.equal((await anonymous()).status, 401);
  });

  // One proxy hop sits in front of the API, so only the last address counts.
  it("cannot be escaped by inventing X-Forwarded-For entries", async () => {
    let n = 0;
    const spoofed = () => anonymous({ "X-Forwarded-For": `10.0.${(n += 1) % 250}.${n % 199}, 203.0.113.7` });
    await hit(300, spoofed);
    assert.equal((await spoofed()).status, 429);
  });

  it("counts a different IP separately", async () => {
    await hit(301, () => anonymous({ "X-Forwarded-For": "203.0.113.7" }));
    assert.equal((await anonymous({ "X-Forwarded-For": "203.0.113.8" })).status, 401);
  });
});

describe("the demo limit: 30 starts per 15 minutes per IP", () => {
  it("starts 30 demos, refuses the 31st and creates nothing for it", async () => {
    assert.equal(count(await hit(30, startDemo), 200), 30);
    const before = await api.models.User.countDocuments();
    const over = await startDemo();
    assert.equal(over.status, 429);
    assert.ok(!over.body.token);
    assert.equal(await api.models.User.countDocuments(), before);
  });

  it("leaves the rest of the API usable once demo starts are refused", async () => {
    const { token } = await api.makeUser();
    await hit(31, startDemo);
    assert.equal((await api.call("/api/auth/me", token)).status, 200);
  });

  it("allows demos again after the window", async () => {
    const opened = Date.now();
    await hit(31, startDemo);
    at(opened + WINDOW - 1000);
    assert.equal((await startDemo()).status, 429);
    at(opened + WINDOW + 1000);
    assert.equal((await startDemo()).status, 200);
  });
});

describe("the test notification limit: 5 per hour per user", () => {
  const test = (token) => api.call("/api/push/test", token, "POST", {});

  it("answers five, refuses the sixth, and counts each user separately", async () => {
    const one = await api.makeUser();
    const two = await api.makeUser();
    for (let i = 0; i < 5; i += 1) assert.equal((await test(one.token)).status, 200, `#${i + 1}`);
    assert.equal((await test(one.token)).status, 429);
    assert.equal((await test(two.token)).status, 200);
  });

  it("resets after an hour, not after the API's 15 minutes", async () => {
    const { token } = await api.makeUser();
    const opened = Date.now();
    for (let i = 0; i < 5; i += 1) await test(token);
    at(opened + WINDOW + 1000);
    assert.equal((await test(token)).status, 429);
    at(opened + HOUR + 1000);
    assert.equal((await test(token)).status, 200);
  });
});

// What helmet() sends by default.
const SECURITY_HEADERS = {
  "content-security-policy": /default-src 'self'/,
  "cross-origin-opener-policy": /^same-origin$/,
  "cross-origin-resource-policy": /^same-origin$/,
  "origin-agent-cluster": /^\?1$/,
  "referrer-policy": /^no-referrer$/,
  "strict-transport-security": /^max-age=31536000; includeSubDomains$/,
  "x-content-type-options": /^nosniff$/,
  "x-dns-prefetch-control": /^off$/,
  "x-download-options": /^noopen$/,
  "x-frame-options": /^SAMEORIGIN$/,
  "x-permitted-cross-domain-policies": /^none$/,
  "x-xss-protection": /^0$/,
};
const assertSecured = (r, what) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.match(r.headers.get(name) ?? "(missing)", value, `${what}: ${name}`);
  }
  assert.equal(r.headers.get("x-powered-by"), null, `${what}: x-powered-by`);
};
// fetch would follow the sign-in redirect off to Google.
const raw = (path, init) => fetch(`${api.base}${path}`, { redirect: "manual", ...init });

describe("security headers are on every response", () => {
  it("on successful responses", async () => {
    const { token } = await api.makeUser();
    for (const path of ["/healthz", "/readyz", "/api/health"]) assertSecured(await api.call(path), path);
    assertSecured(await api.call("/api/auth/me", token), "me");
    assertSecured(await api.expense(token, api.today(), 5), "created");
    assertSecured(await startDemo(), "demo");
  });

  it("on refusals: no token, unknown route, bad input", async () => {
    const { token } = await api.makeUser();
    const cases = {
      "401": [await anonymous(), 401],
      "unknown API route": [await api.call("/api/nope", token), 404],
      "unknown path": [await api.call("/nope"), 404],
      "malformed JSON": [await api.call("/api/transactions", token, "POST", "{not json"), 400],
      "huge body": [await api.call("/api/transactions", token, "POST", { description: "x".repeat(2_000_000) }), 413],
    };
    for (const [what, [r, status]] of Object.entries(cases)) {
      assert.equal(r.status, status, what);
      assertSecured(r, what);
    }
  });

  it("on the Google sign-in redirect", async () => {
    const r = await raw("/api/auth/google?nonce=abcdefghijklmnopqrstuvwxyz012345");
    assert.equal(r.status, 302);
    assertSecured(r, "redirect");
  });

  it("on a 429", async () => {
    await hit(300, () => anonymous());
    const r = await anonymous();
    assert.equal(r.status, 429);
    assertSecured(r, "429");
  });

  it("on a preflight and on a request from another origin", async () => {
    const preflight = await raw("/api/transactions", {
      method: "OPTIONS",
      headers: { Origin: CLIENT, "Access-Control-Request-Method": "POST" },
    });
    assertSecured(preflight, "preflight");
    assertSecured(await anonymous({ Origin: "https://evil.example" }), "refused origin");
  });
});

describe("cross-origin requests", () => {
  const allowed = (r) => r.headers.get("access-control-allow-origin");
  const preflight = (origin, method) => raw("/api/transactions", {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": method,
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });
  const REFUSED = [
    "https://evil.example",
    "https://localhost:5173",
    "http://localhost:5174",
    "http://localhost",
    "http://127.0.0.1:5173",
    "http://localhost:5173.evil.example",
    "http://evil.localhost:5173",
    "http://localhost:51730",
    "http://localhost:5173/",
    "null",
  ];

  it("lets the app's own origin read answers, and never with a wildcard", async () => {
    const { token } = await api.makeUser();
    const r = await api.call("/api/auth/me", token, "GET", undefined, { Origin: CLIENT });
    assert.equal(r.status, 200);
    assert.equal(allowed(r), CLIENT);
  });

  it("passes the app's preflight for every method and header it sends", async () => {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const r = await preflight(CLIENT, method);
      assert.ok(r.ok, `${method} → ${r.status}`);
      assert.equal(allowed(r), CLIENT, method);
      assert.match(r.headers.get("access-control-allow-methods") ?? "", new RegExp(method));
      const headers = (r.headers.get("access-control-allow-headers") ?? "").toLowerCase();
      for (const name of ["authorization", "content-type"]) assert.ok(headers.includes(name), `${method}: ${name}`);
    }
  });

  it("lets the app read errors too, including a 401 and a 429", async () => {
    const mine = () => anonymous({ Origin: CLIENT });
    const unauthorised = await mine();
    assert.equal(unauthorised.status, 401);
    assert.equal(allowed(unauthorised), CLIENT);
    await hit(299, () => anonymous());
    const limited = await mine();
    assert.equal(limited.status, 429);
    assert.equal(allowed(limited), CLIENT);
  });

  it("answers a request with no origin", async () => {
    const { token } = await api.makeUser();
    assert.equal((await api.call("/api/auth/me", token)).status, 200);
  });

  it("gives no other origin permission to read an answer", async () => {
    const { token } = await api.makeUser();
    for (const origin of REFUSED) {
      const r = await api.call("/api/auth/me", token, "GET", undefined, { Origin: origin });
      assert.equal(allowed(r), null, origin);
    }
  });

  it("fails every other origin's preflight", async () => {
    for (const origin of REFUSED) {
      assert.equal(allowed(await preflight(origin, "DELETE")), null, origin);
    }
  });

  it("turns another origin away without a server error", async () => {
    const { token } = await api.makeUser();
    const r = await api.call("/api/auth/me", token, "GET", undefined, { Origin: "https://evil.example" });
    assert.ok(r.status < 500, String(r.status));
    assert.ok((await preflight("https://evil.example", "POST")).status < 500);
  });
});
