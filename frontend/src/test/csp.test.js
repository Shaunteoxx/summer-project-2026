// Ticket 28: the session token sits in localStorage, so the CSP is what stops
// an injected script sending it somewhere else.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(here, "../../vercel.json"), "utf8"));
const csp = config.headers[0].headers.find((h) => h.key === "Content-Security-Policy").value;
const sources = Object.fromEntries(
  csp.split(";").map((part) => part.trim().split(/\s+/)).map(([name, ...rest]) => [name, rest])
);

describe("Content-Security-Policy", () => {
  it("lets script talk only to the app and its API", () => {
    expect(sources["connect-src"]).toEqual([
      "'self'",
      "https://summer-project-2026-702808737257.asia-southeast1.run.app",
    ]);
  });

  it("loads images only from the app and Google avatars", () => {
    expect(sources["img-src"]).toEqual(["'self'", "data:", "https://lh3.googleusercontent.com"]);
  });
});
