// The story server names every API request it refuses. No port needed: a
// stand-in app rewrites req.url as Express's routers do.
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { nameRefusals } from "../story/refusals.js";

const answer = (status, url) => {
  const lines = [];
  const app = (req) => (req.url = req.url.replace("/api/auth", ""));
  const res = Object.assign(new EventEmitter(), { statusCode: status });
  nameRefusals(app, (line) => lines.push(line))({ method: "GET", url }, res);
  res.emit("finish");
  return lines;
};

describe("a refused request", () => {
  it("is named by the whole path it was sent to", () => {
    expect(answer(401, "/api/auth/me?x=1")).toEqual(["401 GET /api/auth/me?x=1"]);
  });

  it.each([200, 201, 304])("says nothing for a %s", (status) => {
    expect(answer(status, "/api/auth/me")).toEqual([]);
  });
});
