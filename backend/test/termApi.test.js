// The /api/period/term endpoints, against the real Express app and an in-memory
// MongoDB. Term mode is the one where a window has money without any income row
// of its own, so the cases worth guarding are the ones where that money either
// goes missing or gets counted twice.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

const SECRET = "test-jwt-secret-at-least-32-characters-long";

let mongo;
let server;
let base;
let User;
let BudgetPeriod;
let BudgetTerm;
let Transaction;
let signToken;

const call = async (path, token, method = "GET", body) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

let userSeq = 0;
const makeUser = (overrides = {}) => {
  userSeq += 1;
  return User.create({
    googleId: `google-t${userSeq}`,
    username: `tuser${userSeq}`,
    email: `tuser${userSeq}@example.com`,
    ...overrides,
  });
};

// The API clamps `today` to the server's clock, so tests anchor on the real
// date rather than a fixed one.
const todayYmd = () => new Date().toISOString().slice(0, 10);
const shift = (days) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
/** The 1st of the calendar month `n` months back from today. */
const monthStart = (back = 0) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1))
    .toISOString()
    .slice(0, 10);
};

/** savingsByMonth's "YYYY-M" key (0-based month) for `n` months back from today. */
const monthKey = (back = 0) => {
  const d = new Date(`${monthStart(back)}T00:00:00.000Z`);
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "development",
    MONGO_URI: mongo.getUri("termtest"),
    JWT_SECRET: SECRET,
    CLIENT_URL: "http://localhost:5173",
    SERVER_URL: "http://localhost:5000",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  });

  const { app } = await import("../index.js");
  ({ default: User } = await import("../models/User.js"));
  ({ default: BudgetPeriod } = await import("../models/BudgetPeriod.js"));
  ({ default: BudgetTerm } = await import("../models/BudgetTerm.js"));
  ({ default: Transaction } = await import("../models/Transaction.js"));
  ({ signToken } = await import("../middleware/auth.js"));

  await mongoose.connect(process.env.MONGO_URI);
  server = app.listen(0);
  await once(server, "listening");
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  await Promise.all([
    BudgetPeriod.deleteMany({}),
    BudgetTerm.deleteMany({}),
    Transaction.deleteMany({}),
  ]);
});

const addTxn = (userId, ymd, type, amount, category = type === "income" ? "Allowance" : "F & B") => {
  const date = new Date(`${ymd}T00:00:00.000Z`);
  return Transaction.create({
    userId,
    description: `${type} ${ymd}`,
    amount,
    type,
    category,
    date,
    month: date.getUTCMonth(),
    year: date.getUTCFullYear(),
  });
};

/** A user three months into a six-month term funded with one lump sum. */
async function midTerm({ lump = 6000, months = 6, back = 2 } = {}) {
  const user = await makeUser();
  const token = signToken(user);
  const start = monthStart(back);
  const created = await call("/api/period/term", token, "POST", { start, months });
  await addTxn(user._id, start, "income", lump);
  return { user, token, start, term: created.body };
}

describe("setting up a term", () => {
  it("creates one and switches the user into term mode", async () => {
    const user = await makeUser();
    const token = signToken(user);

    const { status, body } = await call("/api/period/term", token, "POST", {
      start: monthStart(1),
      months: 6,
    });
    assert.equal(status, 201);
    assert.equal(body.months, 6);
    assert.ok(body.id);

    const fresh = await User.findById(user._id);
    assert.equal(fresh.budgetMode, "term");
  });

  it("turns repeating savings on, starting from this month's target", async () => {
    // A target from months back that was never repeated. Switching repeat on
    // must not carry it into this month on the next load.
    const user = await makeUser();
    const token = signToken(user);
    await call("/api/auth/savings", token, "PUT", { key: monthKey(3), amount: 250 });

    await call("/api/period/term", token, "POST", { start: monthStart(0), months: 6 });
    await call(`/api/period?today=${todayYmd()}`, token);

    const fresh = await User.findById(user._id);
    assert.equal(fresh.repeatSavings, true);
    assert.equal(fresh.savingsByMonth.get(monthKey(0)), 0);
  });

  it("keeps a target already set for this month", async () => {
    const user = await makeUser();
    const token = signToken(user);
    await call("/api/auth/savings", token, "PUT", { key: monthKey(0), amount: 150 });

    await call("/api/period/term", token, "POST", { start: monthStart(0), months: 6 });

    const fresh = await User.findById(user._id);
    assert.equal(fresh.repeatSavings, true);
    assert.equal(fresh.savingsByMonth.get(monthKey(0)), 150);
  });

  it("leaves repeat off once it has been turned off", async () => {
    const user = await makeUser();
    const token = signToken(user);
    const { body: term } = await call("/api/period/term", token, "POST", {
      start: monthStart(0),
      months: 6,
    });
    await call("/api/auth/savings", token, "PUT", {
      key: monthKey(0),
      amount: 100,
      repeat: false,
    });

    // Only setting a term up switches it on; editing one doesn't.
    await call(`/api/period/term/${term.id}`, token, "PATCH", { months: 4 });

    const fresh = await User.findById(user._id);
    assert.equal(fresh.repeatSavings, false);
  });

  it("derives the end date from the month count", async () => {
    const token = signToken(await makeUser());
    const { body } = await call("/api/period/term", token, "POST", {
      start: "2026-01-01",
      months: 6,
    });
    assert.equal(body.end, "2026-06-30");
  });

  it("ends one on the month's last day when its end date is missing", async () => {
    // ADR 0003: 31 Jan for a month ends 28 Feb, not the day before the clamped
    // date, so 28 Feb isn't left belonging to no term.
    const token = signToken(await makeUser());
    const { body } = await call("/api/period/term", token, "POST", {
      start: "2026-01-31",
      months: 1,
    });
    assert.equal(body.end, "2026-02-28");
  });

  it("refuses a length outside one to twelve months", async () => {
    const token = signToken(await makeUser());
    for (const months of [0, 13, 2.5, "six"]) {
      const { status } = await call("/api/period/term", token, "POST", {
        start: monthStart(1),
        months,
      });
      assert.equal(status, 400, `months=${months} should be rejected`);
    }
  });

  it("refuses a start date in the future", async () => {
    const token = signToken(await makeUser());
    const { status } = await call("/api/period/term", token, "POST", {
      start: shift(30),
      months: 6,
    });
    assert.equal(status, 400);
  });

  it("refuses one that overlaps a term already set up", async () => {
    const token = signToken(await makeUser());
    await call("/api/period/term", token, "POST", { start: monthStart(2), months: 6 });

    const { status, body } = await call("/api/period/term", token, "POST", {
      start: monthStart(1),
      months: 6,
    });
    assert.equal(status, 409);
    assert.match(body.message, /overlaps/);
  });

  it("is open to a demo sandbox, like any other account", async () => {
    const token = signToken(await makeUser({ isDemo: true }));
    const { status } = await call("/api/period/term", token, "POST", {
      start: monthStart(1),
      months: 6,
    });
    assert.equal(status, 201);
  });
});

describe("editing and removing a term", () => {
  it("re-derives the end date when the length changes", async () => {
    const { token, term } = await midTerm();
    const { status, body } = await call(`/api/period/term/${term.id}`, token, "PATCH", {
      months: 3,
    });
    assert.equal(status, 200);
    assert.equal(body.months, 3);
    assert.notEqual(body.end, term.end);
  });

  // ADR 0003 moved the end of a term whose end date doesn't exist. A term saved
  // under the old rule keeps the end it was stored with until it is edited, so
  // a running term's split of money doesn't shift under the user.
  describe("a term saved before the month's-last-day rule", () => {
    // 31 Aug for a month, as the old rule stored it: the day before 30 Sep.
    const savedUnderOldRule = async () => {
      const user = await makeUser({ budgetMode: "term" });
      const saved = await BudgetTerm.create({
        userId: user._id,
        start: "2026-08-31",
        end: "2026-09-29",
        months: 1,
      });
      return { token: signToken(user), id: String(saved._id) };
    };

    it("keeps its stored end while untouched", async () => {
      const { token, id } = await savedUnderOldRule();
      const { body } = await call(`/api/period?today=${todayYmd()}`, token);
      assert.equal(body.terms.find((t) => t.id === id).end, "2026-09-29");
    });

    it("moves to the month's last day once edited", async () => {
      const { token, id } = await savedUnderOldRule();
      const { status, body } = await call(`/api/period/term/${id}`, token, "PATCH", {
        start: "2026-08-31",
        months: 1,
      });
      assert.equal(status, 200);
      assert.equal(body.end, "2026-09-30");
    });

    it("re-derives a new length with the new rule, across a year boundary", async () => {
      const { token, id } = await savedUnderOldRule();
      const { body } = await call(`/api/period/term/${id}`, token, "PATCH", { months: 6 });
      assert.equal(body.end, "2027-02-28");
    });
  });

  it("refuses a re-date that collides with another term", async () => {
    const token = signToken(await makeUser());
    await call("/api/period/term", token, "POST", { start: "2026-01-01", months: 3 });
    const second = await call("/api/period/term", token, "POST", {
      start: "2026-04-01",
      months: 3,
    });

    const { status } = await call(`/api/period/term/${second.body.id}`, token, "PATCH", {
      start: "2026-02-01",
    });
    assert.equal(status, 409);
  });

  it("keeps the transactions when the window goes", async () => {
    const { user, token, term, start } = await midTerm();
    const { status } = await call(`/api/period/term/${term.id}`, token, "DELETE");
    assert.equal(status, 200);

    assert.equal(await BudgetTerm.countDocuments({ userId: user._id }), 0);
    assert.equal(await Transaction.countDocuments({ userId: user._id }), 1);
    assert.ok(start);
  });

  it("404s on someone else's term", async () => {
    const { term } = await midTerm();
    const stranger = signToken(await makeUser());
    const { status } = await call(`/api/period/term/${term.id}`, stranger, "DELETE");
    assert.equal(status, 404);
  });
});

describe("reading a term", () => {
  it("reports the cycle running now, not the whole term", async () => {
    const { token } = await midTerm();
    const { body } = await call(`/api/period?today=${todayYmd()}`, token);

    assert.equal(body.mode, "term");
    assert.equal(body.status, "active");
    assert.equal(body.term.months, 6);
    // The window the user lives in is this calendar month.
    assert.equal(body.current.start, monthStart(0));
    assert.equal(body.current.cycle, 3);
    assert.equal(body.current.cycles, 6);
  });

  it("lists the cycles as history without mangling them", async () => {
    const { token } = await midTerm();
    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    assert.equal(body.history.length, 6);
    // toPeriod would have read `length` off a cycle and returned undefined.
    assert.ok(body.history.every((c) => c.days > 0));
    assert.ok(body.history.every((c) => c.start && c.end));
  });

  it("says lapsed once the term has run out", async () => {
    const token = signToken(await makeUser());
    await call("/api/period/term", token, "POST", { start: "2026-01-01", months: 2 });
    // Ask about today, which is long past that term.
    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    assert.equal(body.status, "lapsed");
    assert.equal(body.current, null);
    assert.ok(body.previous);
  });
});

describe("the money a cycle has", () => {
  it("splits a lump sum evenly across the months it covers", async () => {
    const { token } = await midTerm({ lump: 6000, months: 6, back: 0 });
    const { body } = await call(`/api/auth/home?today=${todayYmd()}`, token);
    assert.equal(body.periodFunding, 1000);
  });

  it("funds a later cycle from a lump sum logged in the first", async () => {
    const { token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    const { body } = await call(`/api/auth/home?today=${todayYmd()}`, token);

    // No income landed in this cycle at all, yet it has money. Nothing was spent
    // in the two cycles before it either, so the whole $6,000 is still there and
    // spreads over the four months that are left — underspending earlier months
    // is supposed to make the later ones bigger.
    assert.equal(body.periodIncome, 0);
    assert.equal(body.periodFunding, 1500);
    assert.equal(body.leftToSpend, 1500);
  });

  it("does not sit an empty state on top of a live budget", async () => {
    const { token } = await midTerm();
    const { body } = await call(`/api/streak?today=${todayYmd()}`, token);
    // The bug this guards: gating on income logged *this* window would tell a
    // funded user to go and add their income.
    assert.equal(body.hasIncome, true);
    assert.ok(body.period.funding > 0);
  });

  it("shrinks a later cycle after an overspend", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    const before = await call(`/api/auth/home?today=${todayYmd()}`, token);

    // Blow the first cycle: $2,000 against a $1,000 slice.
    await addTxn(user._id, monthStart(2), "expense", 2000);
    const after = await call(`/api/auth/home?today=${todayYmd()}`, token);

    assert.ok(
      after.body.periodFunding < before.body.periodFunding,
      `${after.body.periodFunding} should be under ${before.body.periodFunding}`
    );
  });

  it("leaves a thrifty cycle better off than a spent one", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });

    // $100 spent in the first cycle, well under its slice.
    await addTxn(user._id, monthStart(2), "expense", 100);
    const thrifty = await call(`/api/auth/home?today=${todayYmd()}`, token);

    // Now take it up to a full slice's worth and the later cycle has less.
    await addTxn(user._id, monthStart(2), "expense", 900);
    const spent = await call(`/api/auth/home?today=${todayYmd()}`, token);

    assert.ok(
      thrifty.body.periodFunding > spent.body.periodFunding,
      `${thrifty.body.periodFunding} should beat ${spent.body.periodFunding}`
    );
  });

  it("counts a mid-term top-up into the pot", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    const before = await call(`/api/auth/home?today=${todayYmd()}`, token);

    await addTxn(user._id, monthStart(1), "income", 400);
    const after = await call(`/api/auth/home?today=${todayYmd()}`, token);
    assert.ok(after.body.periodFunding > before.body.periodFunding);
  });

  it("counts money paid back past a bill into the pot, like a top-up", async () => {
    // Two identical terms, last month: one gets a $400 gift, the other a $100
    // dinner that friends paid back $500 for. Both leave $400 more in the pot.
    const gifted = await midTerm({ lump: 6000, months: 6, back: 2 });
    await addTxn(gifted.user._id, monthStart(1), "income", 400, "Gifts");

    const tipped = await midTerm({ lump: 6000, months: 6, back: 2 });
    const dinner = await addTxn(tipped.user._id, monthStart(1), "expense", 100);
    await Transaction.updateOne({ _id: dinner._id }, { paidBack: 500 });

    const [a, b] = await Promise.all(
      [gifted, tipped].map(({ token }) => call(`/api/auth/home?today=${todayYmd()}`, token))
    );
    assert.equal(b.body.periodFunding, a.body.periodFunding);
  });
});

describe("term mode and the accounts card", () => {
  it("shows the cycle's funding and still reconciles", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    await addTxn(user._id, todayYmd(), "expense", 200);

    const { body } = await call(`/api/accounts?today=${todayYmd()}`, token);
    assert.equal(body.totals.funding, 1500);
    // Nothing came in this cycle, so what moved through the accounts is negative
    // while the budget is not — which is exactly why the card needs the row.
    assert.equal(body.totals.net, -200);
    assert.equal(body.totals.leftToSpend, 1300);

    // The identity the card rests on is untouched: funding is in no account.
    const summed =
      body.accounts.reduce((n, a) => n + a.net, 0) + (body.unassigned?.net ?? 0);
    assert.equal(summed, body.totals.net);
  });

  it("names where the money came from, largest first", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    // A gift last month, and a job next month that isn't in this cycle's pot.
    await addTxn(user._id, monthStart(1), "income", 50, "Gifts");
    await addTxn(user._id, shift(40), "income", 900, "Job");

    const { body } = await call(`/api/accounts?today=${todayYmd()}`, token);
    assert.deepEqual(body.period.fundedBy, ["Allowance", "Gifts"]);
  });

  it("names nothing outside term mode", async () => {
    const user = await makeUser();
    await addTxn(user._id, todayYmd(), "income", 500);
    const { body } = await call(`/api/accounts?today=${todayYmd()}`, signToken(user));
    assert.equal(body.period.funding, null);
    assert.deepEqual(body.period.fundedBy, []);
  });
});

describe("deleting the account", () => {
  it("takes the term with it", async () => {
    const { user, token } = await midTerm();
    assert.equal(await BudgetTerm.countDocuments({ userId: user._id }), 1);

    const res = await call("/api/auth/me", token, "DELETE");
    assert.equal(res.status, 200);
    assert.equal(await BudgetTerm.countDocuments({ userId: user._id }), 0);
  });
});

describe("switching modes", () => {
  it("keeps all three modes' data through a round trip", async () => {
    const user = await makeUser();
    const token = signToken(user);

    // Month mode's savings target.
    await call("/api/auth/savings", token, "PUT", { key: "2026-0", amount: 150 });
    // A days-mode period.
    await call("/api/period", token, "POST", { start: "2026-01-01", length: 30 });
    // And a term.
    await call("/api/period/term", token, "POST", { start: "2026-03-01", months: 3 });

    for (const mode of ["month", "days", "term", "month"]) {
      const { status } = await call("/api/period/mode", token, "PUT", { mode });
      assert.equal(status, 200);
    }

    const fresh = await User.findById(user._id);
    assert.equal(fresh.budgetMode, "month");
    assert.equal(fresh.savingsByMonth.get("2026-0"), 150);
    assert.equal(await BudgetPeriod.countDocuments({ userId: user._id }), 1);
    assert.equal(await BudgetTerm.countDocuments({ userId: user._id }), 1);
  });

  it("rejects a mode it doesn't have", async () => {
    const token = signToken(await makeUser());
    const { status } = await call("/api/period/mode", token, "PUT", { mode: "yearly" });
    assert.equal(status, 400);
  });
});

describe("term mode on the leaderboard", () => {
  it("scores a term-mode friend on the allowance their finished cycles drew", async () => {
    const me = await makeUser();
    const friend = await makeUser();
    me.friends.push(friend._id);
    await me.save();

    // The friend is in month three of a six-month allowance, with the lump sum
    // logged back in month one and $500 spent this month.
    const friendToken = signToken(friend);
    const start = monthStart(2);
    await call("/api/period/term", friendToken, "POST", { start, months: 6 });
    await addTxn(friend._id, start, "income", 6000);
    await addTxn(friend._id, todayYmd(), "expense", 500);

    // Me: plain month mode, $200 in and $50 out.
    await addTxn(me._id, todayYmd(), "income", 200);
    await addTxn(me._id, todayYmd(), "expense", 50);

    const res = await call(`/api/friends/comparison?today=${todayYmd()}`, signToken(me));
    assert.equal(res.status, 200);
    const rows = Object.fromEntries(res.body.leaderboard.map((r) => [r.username, r]));

    // Two cycles have finished. They were funded $1,000 and $1,200 out of the
    // $6,000 and spent none of it, so $2,200 is genuinely kept. The $500 spent
    // this month belongs to the cycle still running and isn't counted yet —
    // and neither is the $3,800 the term hasn't released.
    assert.equal(rows[friend.username].totalSaved, 2200);
    assert.equal(rows[friend.username].percentageSaved, 100);
    // Reading raw income would have credited the friend the whole $6,000 lump
    // sum as earned-and-kept before they had lived a month of it.
    assert.equal(rows[me.username].totalSaved, 0);
    assert.equal(rows[me.username].percentageSaved, 0);
  });

  it("does not write to a term-mode friend's account from the leaderboard", async () => {
    const friend = await makeUser({ repeatSavings: true });
    const friendToken = signToken(friend);
    await call("/api/period/term", friendToken, "POST", { start: monthStart(1), months: 6 });

    const me = await makeUser();
    me.friends.push(friend._id);
    await me.save();

    const res = await call(`/api/friends/comparison?today=${todayYmd()}`, signToken(me));
    assert.equal(res.status, 200);

    const now = new Date();
    const thisMonthKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}`;
    const after = await User.findById(friend._id);
    assert.equal(after.savingsByMonth.has(thisMonthKey), false);
  });
});

describe("where the whole term stands", () => {
  it("reports the term's running totals alongside the cycle's", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    await addTxn(user._id, monthStart(2), "expense", 800);
    await addTxn(user._id, monthStart(1), "expense", 700);
    await addTxn(user._id, todayYmd(), "expense", 150);

    const { body } = await call(`/api/period?today=${todayYmd()}`, token);

    // The cycle is this month; the term is all six.
    assert.equal(body.current.start, monthStart(0));
    assert.equal(body.term.months, 6);
    assert.equal(body.term.income, 6000);
    assert.equal(body.term.spent, 1650);
    assert.equal(body.term.left, 4350);
  });

  it("counts spending later in the term, not just up to today", async () => {
    // The aggregation buckets against the cycle rather than filtering to it;
    // a row after the active cycle used to fall outside the scan entirely.
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    await addTxn(user._id, monthStart(-1), "expense", 90);

    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    assert.equal(body.term.spent, 90);
    assert.equal(body.term.left, 5910);
  });

  it("leaves the totals null outside term mode", async () => {
    const token = signToken(await makeUser());
    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    assert.equal(body.term, null);
  });
});

// The tracker lists what each month of the allowance was given. Past months
// have an answer; a month still to come does not, because its share depends on
// spending that hasn't happened yet.
describe("what each cycle was given", () => {
  it("prices every month up to and including this one", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    await addTxn(user._id, monthStart(2), "expense", 600);
    await addTxn(user._id, monthStart(1), "expense", 900);

    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    const by = Object.fromEntries(body.history.map((c) => [c.start, c.funding]));

    // $6,000 over 6 -> $1,000. Then $6,000-600 over 5 -> $1,080. Then
    // $6,000-1,500 over 4 -> $1,125: underspending twice lifted this month.
    assert.equal(by[monthStart(2)], 1000);
    assert.equal(by[monthStart(1)], 1080);
    assert.equal(by[monthStart(0)], 1125);
    assert.equal(body.current.funding, 1125);
  });

  it("charges a past month only your share of a bill friends paid back", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 1 });
    const date = new Date(`${monthStart(1)}T00:00:00.000Z`);
    await Transaction.create({
      userId: user._id,
      description: "Group dinner",
      amount: 900,
      paidBack: 300,
      type: "expense",
      category: "F & B",
      date,
      month: date.getUTCMonth(),
      year: date.getUTCFullYear(),
    });

    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    // $6,000 − $600 over the 5 months left -> $1,080. Charging the whole $900
    // would have left $1,020, as if the repayment never came.
    assert.equal(body.current.funding, 1080);
  });

  it("leaves a month still to come unpriced", async () => {
    const { token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    const { body } = await call(`/api/period?today=${todayYmd()}`, token);

    const future = body.history.filter((c) => c.start > monthStart(0));
    assert.equal(future.length, 3);
    assert.ok(
      future.every((c) => c.funding === null),
      "a cycle after this one can't be priced yet"
    );
  });

  it("adds up: every settled month's share plus what's left equals the pot", async () => {
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 2 });
    await addTxn(user._id, monthStart(2), "expense", 1000);
    await addTxn(user._id, monthStart(1), "expense", 1000);

    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    // Spending exactly each month's share leaves the next one unchanged.
    const settled = body.history.filter((c) => c.funding !== null);
    assert.equal(settled.length, 3);
    assert.ok(settled.every((c) => c.funding === 1000));
  });
});

// A savings target is reserved out of each month's share, and once the month is
// over it's taken to have gone to savings — the assumption month mode makes. The
// bug this guards: the target never left the pot, so it read as an underspend
// and the next month was handed it back to spend. Only the last month's target
// ever survived the term.
describe("a savings target in a term", () => {
  /** Mid-term, $200 a month, with both finished months spent exactly on budget. */
  async function onBudget() {
    const setup = await midTerm({ lump: 6000, months: 6, back: 2 });
    for (const back of [2, 1, 0]) {
      await call("/api/auth/savings", setup.token, "PUT", {
        key: monthKey(back),
        amount: 200,
      });
    }
    // Each month's budget is its $1,000 share less the $200 target.
    await addTxn(setup.user._id, monthStart(2), "expense", 800);
    await addTxn(setup.user._id, monthStart(1), "expense", 800);
    return setup;
  }

  it("keeps each finished month's target out of the months after it", async () => {
    const { token } = await onBudget();
    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    const by = Object.fromEntries(body.history.map((c) => [c.start, c.funding]));

    // Staying on budget leaves the split where it started. With the targets
    // left in the pot this read $1,000, $1,040, $1,100 — the $200s coming back.
    assert.equal(by[monthStart(2)], 1000);
    assert.equal(by[monthStart(1)], 1000);
    assert.equal(body.current.funding, 1000);
  });

  it("counts the finished months' targets as saved, not as left", async () => {
    const { token } = await onBudget();
    const { body } = await call(`/api/period?today=${todayYmd()}`, token);

    // This month's $200 is still reserved inside its budget, so only the two
    // finished months have saved anything yet.
    assert.equal(body.term.spent, 1600);
    assert.equal(body.term.saved, 400);
    assert.equal(body.term.left, 4000);
  });

  it("prices the month the same on every screen", async () => {
    // The streak costs cycles from its own scan of the ledger; the other three
    // go through the period context. They have to agree to the cent.
    const { token } = await onBudget();
    const [period, streak, home, accounts] = await Promise.all(
      ["/api/period", "/api/streak", "/api/auth/home", "/api/accounts"].map((path) =>
        call(`${path}?today=${todayYmd()}`, token)
      )
    );

    assert.equal(period.body.current.funding, 1000);
    assert.equal(streak.body.period.funding, 1000);
    assert.equal(home.body.periodFunding, 1000);
    assert.equal(home.body.leftToSpend, 800);
    assert.equal(accounts.body.totals.funding, 1000);
    assert.equal(accounts.body.totals.leftToSpend, 800);
  });

  it("still takes the target out of a month that spent into it", async () => {
    // Last month spends its whole $1,000, target included. The target is taken
    // to have gone to savings anyway, so the five months left share
    // $6,000 − $1,200 = $4,800 rather than $5,000.
    const { user, token } = await midTerm({ lump: 6000, months: 6, back: 1 });
    await call("/api/auth/savings", token, "PUT", { key: monthKey(1), amount: 200 });
    await addTxn(user._id, monthStart(1), "expense", 1000);

    const { body } = await call(`/api/period?today=${todayYmd()}`, token);
    assert.equal(body.current.funding, 960);
  });
});
