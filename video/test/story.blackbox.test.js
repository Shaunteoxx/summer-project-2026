// Black-box checks of the promo video's story server, written from the contract only:
// the story through the real API (Seam 1) and the control port.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const SERVER = fileURLToPath(new URL("../story/server.js", import.meta.url));
const D = "2027-01-19";
const D1 = "2027-01-20";
const FRIENDS = ["junhao", "maegan", "shaun"];

function startServer(extraEnv = {}) {
  const env = { ...process.env, STORY_API_PORT: "0", STORY_CONTROL_PORT: "0" };
  delete env.MONGO_URI;
  const child = spawn(process.execPath, [SERVER], { env: { ...env, ...extraEnv } });
  let output = "";
  child.stderr.on("data", (chunk) => (output += chunk));
  const ready = new Promise((resolve, reject) => {
    createInterface({ input: child.stdout }).on("line", (line) => {
      output += `${line}\n`;
      if (line.startsWith("{")) resolve(JSON.parse(line));
    });
    child.on("exit", (code) => reject(new Error(`server exited ${code}: ${output}`)));
  });
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve({ code, output })));
  return { child, ready, exited };
}

const stop = async ({ child, exited }) => {
  child.kill("SIGTERM");
  await exited;
};

let server;
let urls;
let token;

const send = async (url, init) => {
  const res = await fetch(url, init);
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
};
const control = (path, init) => send(`${urls.control}${path}`, init);
const moveTo = (day) => control("/day", { method: "POST", body: JSON.stringify({ day }) });
const api = (path, init = {}) =>
  send(`${urls.api}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
const phonePlans = async () =>
  (await api("/api/transactions?start=2027-01-01&end=2027-01-31")).body.filter(
    (t) => t.description === "Phone plan"
  );
const money = (text) => Number(String(text).replace(/,/g, ""));

beforeAll(async () => {
  server = startServer();
  urls = await server.ready;
  token = (await control("/token")).body.token;
}, 120_000);

afterAll(() => server && stop(server), 120_000);

// Order matters: D comes first, then D+1.
describe("the story on D", () => {
  let remainingOnD;
  let budgetOnD;

  it("has no Phone plan entry on D, even after Home loads", async () => {
    for (let load = 0; load < 2; load += 1) {
      expect((await api(`/api/auth/home?today=${D}`)).status).toBe(200);
    }
    expect(await phonePlans()).toEqual([]);
  });

  it("budgets by calendar month on D", async () => {
    expect((await api(`/api/period?today=${D}`)).body.mode).toBe("month");
  });

  it("answers no notification wording on D: 409", async () => {
    expect((await control("/notifications")).status).toBe(409);
  });

  it("remembers D's figures for later comparison, after the $1.80 kopi the story logs on D", async () => {
    const saved = await api("/api/transactions", {
      method: "POST",
      body: JSON.stringify({ description: "Kopi", amount: 1.8, type: "expense", category: "F & B", date: D }),
    });
    expect(saved.status).toBe(201);
    const streak = (await api(`/api/streak?today=${D}`)).body;
    remainingOnD = streak.today.remaining;
    budgetOnD = streak.today.budget;
    expect(typeof budgetOnD).toBe("number");
    globalThis.__bbD = { remainingOnD, budgetOnD };
  });
});

describe("the control port refuses hostile input", () => {
  const bad = [
    ["a day that isn't in the story", JSON.stringify({ day: "D+2" })],
    ["a blank body", ""],
    ["an empty object", "{}"],
    ["a list instead of an object", JSON.stringify(["D+1"])],
    ["a list where the day text is expected", JSON.stringify({ day: ["D+1"] })],
    ["an object where the day text is expected", JSON.stringify({ day: { day: "D+1" } })],
    ["a null day", JSON.stringify({ day: null })],
    ["a number for the day", JSON.stringify({ day: 1 })],
    ["a blank day", JSON.stringify({ day: "" })],
    ["a date instead of a day name", JSON.stringify({ day: D1 })],
    ["a lowercase day name", JSON.stringify({ day: "d+1" })],
    ["a huge day string", JSON.stringify({ day: "D".repeat(1_000_000) })],
    ["text that is not JSON", "not json at all"],
  ];

  // Known failure, see BLACKBOX_FINDINGS.md. Bug 3: a list for the day is accepted.
  const known = new Set(["a list where the day text is expected"]);
  for (const [name, body] of bad) {
    // A fresh server per case, so one accepted bad body can't hide the rest.
    (known.has(name) ? it.fails : it)(`refuses ${name} and leaves the day on D`, async () => {
      const own = startServer();
      try {
        const u = await own.ready;
        const refused = await send(`${u.control}/day`, { method: "POST", body });
        const now = await send(`${u.control}/day`);
        expect(now.body.day).toBe("D");
        expect(now.body.date).toBe(D);
        expect(refused.status).toBeGreaterThanOrEqual(400);
        expect(refused.status).toBeLessThan(500);
      } finally {
        await stop(own);
      }
    }, 60_000);
  }

});

describe("the story on D+1", () => {
  it("moves the day and GET /day agrees with where it moved to", async () => {
    const moved = await moveTo("D+1");
    expect(moved.status).toBe(200);
    expect(moved.body.day).toBe("D+1");
    expect(moved.body.date).toBe(D1);
    const now = await control("/day");
    expect(now.body).toEqual(moved.body);
    expect(now.body.now.startsWith(D1)).toBe(true);
  });

  // Known failure, see BLACKBOX_FINDINGS.md. Bug 3.
  it.fails("refuses hostile input on D+1 without moving the day", async () => {
    const own = startServer();
    try {
      const u = await own.ready;
      await send(`${u.control}/day`, { method: "POST", body: JSON.stringify({ day: "D+1" }) });
      for (const body of ["", JSON.stringify(["D"]), JSON.stringify({ day: ["D"] }), "{"]) {
        const refused = await send(`${u.control}/day`, { method: "POST", body });
        expect((await send(`${u.control}/day`)).body.day).toBe("D+1");
        expect(refused.status).toBeGreaterThanOrEqual(400);
        expect(refused.status).toBeLessThan(500);
      }
    } finally {
      await stop(own);
    }
  }, 60_000);

  it("writes exactly one Phone plan, however many times Home loads", async () => {
    for (let load = 0; load < 5; load += 1) {
      expect((await api(`/api/auth/home?today=${D1}`)).status).toBe(200);
    }
    await api("/api/auth/me");
    await api(`/api/streak?today=${D1}`);
    for (let load = 0; load < 3; load += 1) await api(`/api/auth/home?today=${D1}`);
    const plans = await phonePlans();
    expect(plans).toHaveLength(1);
  });

  it("names it Phone plan, $12, dated the 20th, marked monthly", async () => {
    const [entry] = await phonePlans();
    expect(entry.description).toBe("Phone plan");
    expect(entry.amount).toBe(12);
    expect(entry.type).toBe("expense");
    expect(entry.date.slice(0, 10)).toBe(D1);
    const rules = (await api("/api/auth/me")).body.recurring;
    const monthly = rules.filter((r) => r.description === "Phone plan");
    expect(monthly).toHaveLength(1);
    expect(monthly[0].frequency).toBe("monthly");
    expect(monthly[0].dayOfMonth).toBe(20);
    expect(entry.recurringId).toBe(monthly[0].id);
  });

  it("keeps Wei Ling within today's budget, on a Bronze streak of 5, with a higher budget than D", async () => {
    const { remainingOnD, budgetOnD } = globalThis.__bbD;
    const streak = (await api(`/api/streak?today=${D1}`)).body;
    const { badgeFor } = await import("../../frontend/src/lib/streakBadges.js");
    expect(streak.today.spent).toBeLessThanOrEqual(streak.today.budget);
    expect(streak.today.remaining).toBeGreaterThan(0);
    expect(streak.currentStreak).toBe(5);
    expect(badgeFor(streak.currentStreak).name).toBe("Bronze");
    expect(Math.round(streak.today.budget * 100)).toBeGreaterThan(Math.round(budgetOnD * 100));
    expect(typeof remainingOnD).toBe("number");
  });

  it("budgets by calendar month on D+1", async () => {
    expect((await api(`/api/period?today=${D1}`)).body.mode).toBe("month");
  });

  describe("the leaderboard", () => {
    it("lists Wei Ling and her three friends, a friend first, all four rates different", async () => {
      const { status, body } = await api(`/api/friends/comparison?today=${D1}`);
      expect(status).toBe(200);
      const board = body.leaderboard;
      expect(board).toHaveLength(4);
      expect(board.map((p) => p.username).sort()).toEqual(["junhao", "maegan", "shaun", "weiling"]);
      expect(new Set(board.map((p) => p.percentageSaved)).size).toBe(4);
      expect(board[0].username).not.toBe("weiling");
      expect(FRIENDS).toContain(board[0].username);
    });

    it("lists the same three friends on /api/friends as on the board", async () => {
      const friends = (await api("/api/friends")).body;
      expect(friends.map((f) => f.username).sort()).toEqual(FRIENDS);
      const board = (await api(`/api/friends/comparison?today=${D1}`)).body.leaderboard;
      const others = board.filter((p) => p.username !== "weiling").map((p) => p.username).sort();
      expect(others).toEqual(FRIENDS);
    });

    it("agrees between /api/friends and the board on every field both carry", async () => {
      const friends = (await api("/api/friends")).body;
      const board = (await api(`/api/friends/comparison?today=${D1}`)).body.leaderboard;
      for (const friend of friends) {
        const row = board.find((p) => p.username === friend.username);
        for (const [key, value] of Object.entries(friend)) {
          if (!(key in row)) continue;
          if (value === null || typeof value !== "object") expect(row[key]).toEqual(value);
        }
      }
    });

    it("gives the same board when asked twice", async () => {
      const a = (await api(`/api/friends/comparison?today=${D1}`)).body.leaderboard;
      const b = (await api(`/api/friends/comparison?today=${D1}`)).body.leaderboard;
      expect(b).toEqual(a);
    });
  });

  describe("the notifications", () => {
    it("answers 200 on D+1 with a morning and a night message", async () => {
      const { status, body } = await control("/notifications");
      expect(status).toBe(200);
      expect(body.morning).toBeTruthy();
      expect(body.night).toBeTruthy();
    });

    it("titles the morning message in the form \"$… to spend today\"", async () => {
      const { morning } = (await control("/notifications")).body;
      expect(morning.title).toMatch(/^\$[\d,]+\.\d{2} to spend today$/);
    });

    it("gives the 20th's amount, matching the app's own D+1 remaining figure", async () => {
      const { today } = (await api(`/api/streak?today=${D1}`)).body;
      const { morning } = (await control("/notifications")).body;
      const amount = money(morning.title.match(/^\$([\d,]+\.\d{2})/)[1]);
      expect(amount).toBe(Math.round(today.remaining * 100) / 100);
    });

    it("is the message for the 20th, not the 19th", async () => {
      const { remainingOnD } = globalThis.__bbD;
      const { morning } = (await control("/notifications")).body;
      const amount = money(morning.title.match(/^\$([\d,]+\.\d{2})/)[1]);
      expect(amount).not.toBe(Math.round(remainingOnD * 100) / 100);
    });

    it("carries no nudge about yesterday, since the kopi was logged on D", async () => {
      const { morning } = (await control("/notifications")).body;
      expect(`${morning.title} ${morning.body}`).not.toMatch(/yesterday|forgot|nudge|log(ged)? (your|any)/i);
    });

    it("gives the daily reminder's fixed title and text", async () => {
      const { night } = (await control("/notifications")).body;
      expect(night).toEqual({
        title: "Nothing logged today",
        body: "Add today's spending before the day ends so tomorrow's budget stays right.",
      });
    });

    it("asking twice gives the same answer and writes nothing more", async () => {
      const first = (await control("/notifications")).body;
      const second = (await control("/notifications")).body;
      expect(second).toEqual(first);
      expect(await phonePlans()).toHaveLength(1);
    });
  });
});

describe("the database", () => {
  it("is never a real one: a MONGO_URI in the environment stops the server", async () => {
    const refused = startServer({ MONGO_URI: "mongodb://localhost:27017/brokenomore" });
    refused.ready.catch(() => {});
    const { code, output } = await refused.exited;
    expect(code).not.toBe(0);
    expect(output).toMatch(/MONGO_URI/);
  }, 60_000);

  it("stops for a blank-looking but present MONGO_URI too", async () => {
    const refused = startServer({ MONGO_URI: " " });
    refused.ready.catch(() => {});
    const { code } = await refused.exited;
    expect(code).not.toBe(0);
  }, 60_000);
});
