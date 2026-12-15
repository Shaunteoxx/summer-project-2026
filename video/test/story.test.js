// The story the recording tells, proven through the app's own API: starts the
// recording server exactly as the recorder will, then talks to it over HTTP.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALLOWANCE } from "../story/allowance.js";

const SERVER = fileURLToPath(new URL("../story/server.js", import.meta.url));
const D = "2027-01-19";
const D1 = "2027-01-20";
const FIRST_DAY = "2027-01-16";

// Ports of the server's own choosing, so a test run never meets a running one.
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

const json = async (url, init) => {
  const res = await fetch(url, init);
  return { status: res.status, body: await res.json() };
};
const control = (path, init) => json(`${urls.control}${path}`, init);
const moveTo = (day) =>
  control("/day", { method: "POST", body: JSON.stringify({ day }) });

let token;
const api = (path, init = {}) =>
  json(`${urls.api}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });

beforeAll(async () => {
  server = startServer();
  urls = await server.ready;
  token = (await control("/token")).body.token;
}, 60_000);

afterAll(() => server && stop(server));

describe("the control port", () => {
  it("starts on day D and moves the clock between D and D+1", async () => {
    expect((await control("/day")).body).toEqual({
      day: "D",
      date: D,
      now: "2027-01-19T02:00:00.000Z",
    });
    expect((await moveTo("D+1")).body).toEqual({
      day: "D+1",
      date: D1,
      now: "2027-01-20T02:00:00.000Z",
    });
    expect((await control("/day")).body.date).toBe(D1);
    expect((await moveTo("D")).body.date).toBe(D);
  });

  it("refuses a day that isn't in the story", async () => {
    expect((await moveTo("D+2")).status).toBe(400);
    expect((await control("/day")).body.day).toBe("D");
  });

  // The morning job writes what's due, so asking early would add D+1's entries to D.
  it("gives no notification wording before D+1", async () => {
    expect((await control("/notifications")).status).toBe(409);
  });
});

// The card shows a red cross for a broken day, and offers to restore it.
const expectNoBrokenDay = (streak) => {
  expect(streak.breakDay).toBeNull();
  expect(streak.restore).toBeNull();
  expect([...streak.last7, ...streak.periodDays].map((d) => d.status)).not.toContain("break");
};

// In order: the kopi logged on D is what D+1 builds on.
describe("the story", () => {
  let onD;

  it("greets a returning student whose setup is complete and tours are off", async () => {
    const me = (await api("/api/auth/me")).body;
    expect(me.displayName).not.toBe("");
    expect(me.toursOff).toBe(true);
    expect(me.tours).toContain("setup.complete");

    const home = (await api(`/api/auth/home?today=${D}`)).body;
    expect(home.newUser).toBe(false);
    expect(home.emptyThisPeriod).toBe(false);
    expect(home.periodIncome).toBe(ALLOWANCE);
    expect(home.periodSavings).toBe(100);
    expect(home.periodExpenses).toBeGreaterThan(0);
  });

  it("starts on Saturday the 16th, with nothing logged before it", async () => {
    const entries = (await api("/api/transactions?start=2027-01-01&end=2027-01-31")).body;
    const dates = entries.map((t) => t.date.slice(0, 10)).sort();
    expect(dates[0]).toBe(FIRST_DAY);
    expect(entries.find((t) => t.type === "income").date.slice(0, 10)).toBe(FIRST_DAY);
  });

  it("has money left on D after a $1.80 kopi, on a streak of 4", async () => {
    const saved = await api("/api/transactions", {
      method: "POST",
      body: JSON.stringify({
        description: "Kopi",
        amount: 1.8,
        type: "expense",
        category: "F & B",
        date: D,
      }),
    });
    expect(saved.status).toBe(201);

    onD = (await api(`/api/streak?today=${D}`)).body;
    expect(onD.periodStatus).toBe("active");
    expect(onD.period.daysLeft).toBe(13);
    expect(onD.today.spent).toBe(1.8);
    expect(onD.today.remaining).toBeGreaterThan(0);
    expect(onD.currentStreak).toBe(4);
    expect(onD.longestStreak).toBe(4);
    expectNoBrokenDay(onD);
  });

  const phonePlans = async () =>
    (await api("/api/transactions?start=2027-01-01&end=2027-01-31")).body.filter(
      (t) => t.description === "Phone plan"
    );

  it("has no Phone plan entry on D", async () => {
    await api(`/api/auth/home?today=${D}`);
    expect(await phonePlans()).toEqual([]);
  });

  it("has the app write the $12 Phone plan on D+1, once, however often Home loads", async () => {
    await moveTo("D+1");
    for (let load = 0; load < 3; load += 1) {
      expect((await api(`/api/auth/home?today=${D1}`)).status).toBe(200);
    }
    const [entry, ...others] = await phonePlans();
    expect(others).toEqual([]);
    expect(entry).toMatchObject({ description: "Phone plan", amount: 12, type: "expense" });
    expect(entry.date.slice(0, 10)).toBe(D1);
    // What the ledger's Monthly badge is drawn from: the rule that wrote it.
    const [rule] = (await api("/api/auth/me")).body.recurring;
    expect(rule).toMatchObject({ description: "Phone plan", frequency: "monthly", dayOfMonth: 20 });
    expect(entry.recurringId).toBe(rule.id);
  });

  it("gives a higher daily budget on D+1, where the streak of 5 is Bronze", async () => {
    await moveTo("D+1");
    const next = (await api(`/api/streak?today=${D1}`)).body;
    const { badgeFor } = await import("../../frontend/src/lib/streakBadges.js");

    expect(next.periodStatus).toBe("active");
    expect(next.period.daysLeft).toBe(12);
    expect(Math.round(next.today.budget * 100)).toBeGreaterThan(Math.round(onD.today.budget * 100));
    expect(next.currentStreak).toBe(5);
    expect(next.longestStreak).toBe(5);
    // The Phone plan's $12 is within the day's budget, so nothing turns red.
    expect(next.today.spent).toBe(12);
    expect(next.today.remaining).toBeGreaterThan(0);
    expectNoBrokenDay(next);
    expect(badgeFor(onD.currentStreak)).toBeNull();
    expect(badgeFor(next.currentStreak).name).toBe("Bronze");
  });

  it("would ping on the 20th with that day's figure, and at night with the reminder's fixed words", async () => {
    const { today } = (await api(`/api/streak?today=${D1}`)).body;
    const { status, body } = await control("/notifications");

    expect(status).toBe(200);
    // The 20th's message: D's figure differs. No nudge, the kopi was logged on D.
    expect(today.remaining).not.toBe(onD.today.remaining);
    expect(body.morning).toEqual({
      title: `$${today.remaining.toFixed(2)} to spend today`,
      body: "12 days left in this month.",
    });
    expect(body.night).toEqual({
      title: "Nothing logged today",
      body: "Add today's spending before the day ends so tomorrow's budget stays right.",
    });
    // Asking claims nothing, so it can be asked again.
    expect((await control("/notifications")).body).toEqual(body);
  });

  // The app's own leaderboard: what each has kept of what they earned.
  it("ranks Wei Ling among her three friends on D+1, a friend first and no two rates alike", async () => {
    const friends = (await api("/api/friends")).body;
    expect(friends.map((f) => f.username).sort()).toEqual(["junhao", "maegan", "shaun"]);

    const { status, body } = await api(`/api/friends/comparison?today=${D1}`);
    expect(status).toBe(200);
    const board = body.leaderboard;
    expect(board.map((p) => p.username).sort()).toEqual(["junhao", "maegan", "shaun", "weiling"]);
    expect(new Set(board.map((p) => p.percentageSaved)).size).toBe(4);
    expect(board[0].isMe).toBe(false);
    expect(board.map((p) => p.username)).toEqual(["maegan", "shaun", "junhao", "weiling"]);
  });

  // The video only looks through the period sheet: nothing about it changes.
  it("budgets by calendar month on D and on D+1", async () => {
    for (const [day, date] of [["D", D], ["D+1", D1]]) {
      await moveTo(day);
      expect((await api(`/api/period?today=${date}`)).body.mode).toBe("month");
    }
  });
});

describe("the database", () => {
  it("is never a real one: a MONGO_URI in the environment stops the server", async () => {
    const refused = startServer({ MONGO_URI: "mongodb://localhost:27017/brokenomore" });
    refused.ready.catch(() => {});
    const { code, output } = await refused.exited;
    expect(code).not.toBe(0);
    expect(output).toMatch(/MONGO_URI/);
  }, 30_000);
});
