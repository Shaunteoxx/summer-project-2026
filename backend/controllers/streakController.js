import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import { parseYmd, resolveClientToday } from "../lib/validation.js";
import { loadPeriodContext } from "../lib/periodContext.js";
import { ensureCurrentMonthSavings } from "../lib/savingsCarry.js";
import { ensureRecurringDue } from "../lib/recurring.js";
import {
  addDays,
  createPeriodResolver,
  cyclesOfTerm,
  dayFromYmd,
  daysLeftInPeriod,
  periodStatus,
  priceCycles,
  savesForPeriod,
  ymdOf as ymd,
} from "../lib/period.js";
import { incomeAmount, spentAmount } from "../lib/entryFields.js";
import { grossOf, leftToSpendOf } from "../lib/budget.js";

const MAX_STREAK_DAYS = 3660;

/**
 * Price every cycle of every term the user has: `key -> funding`.
 *
 * Settled here by definition — the streak only ever grades days that have
 * happened, so no cycle it asks about is in the future.
 *
 * Empty in month and days mode, which is what leaves their budgets untouched.
 */
function fundingByCycleFor(config, incomeByPeriod, expenseByPeriod) {
  const funding = new Map();
  if (config.mode !== "term") return funding;
  for (const term of config.terms ?? []) {
    const cycles = cyclesOfTerm(term, config.savingsByMonth ?? {});
    for (const [key, value] of priceCycles(cycles, {
      incomeByCycle: incomeByPeriod,
      expenseByCycle: expenseByPeriod,
    })) {
      funding.set(key, value);
    }
  }
  return funding;
}

/**
 * Compute the daily-budget streak from a user's transaction history.
 *
 * Daily budget for a day = (that period's income − savings target − expenses
 * earlier in the period) ÷ days remaining in the period (incl. that day). A day
 * is a "win" if its expenses are ≤ its budget (or it's a no-spend day).
 * Over-budget days break the streak unless the user has manually restored them
 * (a per-period allowance of "saves"). The streak continues across periods.
 *
 * In days mode a day can fall outside every period — between two of them, or
 * before the user started their first. Those days have no budget, so they are
 * marked "untracked" and skipped by the streak entirely: they neither extend it
 * nor break it. Month mode never produces them, since the calendar always
 * covers every day.
 *
 * `config` is { mode, savingsByMonth, periods } — the same inputs the resolver
 * takes, so this stays a pure function the tests can drive without a database.
 */
export function computeStreak(transactions, restoredDays, todayStr, config = {}) {
  const resolve = createPeriodResolver(config);
  const restored = new Set((restoredDays || []).filter((date) => parseYmd(date)));
  // Callers validate that the client's date is close to the server's before
  // getting here, so this only has to parse it — leaving the proximity check to
  // the handlers keeps this function pure and testable at any date.
  const today = parseYmd(todayStr) || startOfUtcToday();
  const todayKey = ymd(today);

  const activePeriod = resolve(todayKey);
  // Status asks which windows exist, the same question loadPeriodContext asks:
  // a term's windows are its cycles, derived here because callers that drive
  // this directly hand over only the terms.
  const windows =
    config.mode === "term"
      ? (config.terms ?? []).flatMap((t) => cyclesOfTerm(t, config.savingsByMonth ?? {}))
      : config.mode === "days"
        ? (config.periods ?? [])
        : [];
  const status = periodStatus(todayKey, activePeriod, windows);

  // Aggregate: expenses per day, and both sides per period. Income logged on an
  // untracked day belongs to no period, so it funds no daily budget — it still
  // counts towards lifetime totals elsewhere.
  const expenseByDay = new Map();
  const incomeByPeriod = new Map();
  const expenseByPeriod = new Map();
  for (const t of transactions) {
    const key = ymd(new Date(t.date));
    const period = resolve(key);
    if (t.type === "expense") {
      // Net of anything friends paid back, on the day of the bill itself.
      const spent = spentAmount(t);
      expenseByDay.set(key, (expenseByDay.get(key) || 0) + spent);
      if (period) {
        expenseByPeriod.set(period.key, (expenseByPeriod.get(period.key) || 0) + spent);
      }
    }
    // An income row, or whatever friends paid back past an expense's bill.
    const earned = incomeAmount(t);
    if (earned > 0 && period) {
      incomeByPeriod.set(period.key, (incomeByPeriod.get(period.key) || 0) + earned);
    }
  }

  const fundingByCycle = fundingByCycleFor(config, incomeByPeriod, expenseByPeriod);

  /** A window's income and, in term mode, its share of the pot. */
  const moneyOf = (period) => ({
    income: incomeByPeriod.get(period.key) ?? 0,
    funding: fundingByCycle.get(period.key) ?? null,
  });
  // What the window has to spread across its days, before its savings target.
  const grossFor = (period) => (period ? grossOf(moneyOf(period)) : 0);

  // A restore counts as used only while the day it covers is still a break
  // (ADR 0004): income logged later can re-grade that day into a win, and then
  // the save comes back. The record stays in `restoredDays`, so if the day
  // breaks again it is covered again — but a period never covers more broken
  // days than it has saves (ADR 0005). Filled in after the walk below; a
  // history with no transactions has no breaks, so it uses no saves.
  const savedByPeriod = new Map();
  const savesUsedIn = (period) => (period ? (savedByPeriod.get(period.key) ?? 0) : 0);
  const savesLeftIn = (period) =>
    period ? Math.max(0, savesForPeriod(period.days) - savesUsedIn(period)) : 0;

  const periodInfo = (period) =>
    period
      ? {
          start: period.start,
          end: period.end,
          days: period.days,
          daysLeft: daysLeftInPeriod(todayKey, period),
          savings: period.savings,
          savesTotal: savesForPeriod(period.days),
          // null outside term mode, where the budget's numerator is the income
          // logged in the window rather than a slice of a pot.
          funding: fundingByCycle.get(period.key) ?? null,
          cycle: period.index === undefined ? null : period.index + 1,
          cycles: period.cycles ?? null,
        }
      : null;

  const empty = {
    hasData: false,
    hasIncome: grossFor(activePeriod) > 0,
    overspentBy: 0,
    leftToSpend: activePeriod
      ? leftToSpendOf({ ...moneyOf(activePeriod), spent: 0, savings: activePeriod.savings })
      : 0,
    periodSavings: activePeriod?.savings ?? 0,
    period: periodInfo(activePeriod),
    periodStatus: status,
    currentStreak: 0,
    longestStreak: 0,
    today: { spent: 0, budget: 0, remaining: 0, within: true },
    savesLeftThisPeriod: savesLeftIn(activePeriod),
    restore: null,
    breakDay: null,
    last7: [],
    periodDays: [],
  };

  if (!transactions.length) return empty;

  // Walk from the first transaction: days before it have no history to judge,
  // and counting them as no-spend wins would hand out a streak for time the
  // user wasn't using the app. Bound the work to ten years even if legacy data
  // contains very old dates.
  const rawFirstDay = dayFromYmd(ymd(new Date(transactions[0].date)));
  const historyFloor = addDays(today, -(MAX_STREAK_DAYS - 1));
  let firstDay = rawFirstDay;
  if (firstDay > today) firstDay = today;
  if (firstDay < historyFloor) firstDay = historyFloor;

  const days = []; // { ymd, spent, budget, status, periodKey }
  let cursor = firstDay;
  let curPeriodKey = null;
  let cumExpense = 0;
  while (ymd(cursor) <= todayKey) {
    const key = ymd(cursor);
    const period = resolve(key);
    const periodKey = period?.key ?? null;
    // Each period spends its own income: reset the running total on every
    // boundary, including moving into or out of an untracked stretch.
    if (periodKey !== curPeriodKey) {
      curPeriodKey = periodKey;
      cumExpense = 0;
    }

    const spent = expenseByDay.get(key) || 0;
    let status;
    let budget = 0;

    if (!period) {
      status = "untracked";
    } else {
      const daysLeft = daysLeftInPeriod(key, period);
      // Reserve the period's savings target before spreading what's left.
      budget =
        daysLeft > 0 ? (grossFor(period) - period.savings - cumExpense) / daysLeft : 0;

      // Over budget: a break unless a save covers it, decided below once every
      // day is graded. A day's budget doesn't depend on another day's cover.
      status = spent === 0 || spent <= budget + 1e-9 ? "win" : "break";
    }

    days.push({ ymd: key, spent, budget, status, periodKey });
    cumExpense += spent;
    cursor = addDays(cursor, 1);
  }

  // Hand each period's saves to its restored breaks, newest restore first:
  // `restoredDays` is in restore order, and the newest restores are the ones
  // holding any save a refund freed. The earliest go uncovered once the saves
  // run out, and are covered again when one frees up.
  const dayByYmd = new Map(days.map((d) => [d.ymd, d]));
  for (const date of [...restored].reverse()) {
    const day = dayByYmd.get(date);
    if (day?.status !== "break") continue;
    const period = resolve(date);
    if (savesUsedIn(period) >= savesForPeriod(period.days)) continue;
    day.status = "saved";
    savedByPeriod.set(period.key, savesUsedIn(period) + 1);
  }

  const todayEntry = days[days.length - 1];
  const todayTracked = todayEntry.status !== "untracked";
  const todayWithin =
    !todayTracked ||
    todayEntry.spent === 0 ||
    todayEntry.spent <= todayEntry.budget + 1e-9;

  // Current streak: count back from today through win/saved days, stopping at
  // the first unrestored break. Untracked days are skipped — they carry no
  // budget, so there is nothing to pass or fail.
  let currentStreak = 0;
  let breakingDate = null;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    if (day.status === "untracked") continue;
    if (i === days.length - 1) {
      // Today counts only once it's on track, but going over doesn't break the
      // streak until the day is done.
      if (todayWithin && todayTracked) currentStreak += 1;
      continue;
    }
    if (day.status === "win" || day.status === "saved") currentStreak += 1;
    else {
      breakingDate = day.ymd;
      break;
    }
  }

  // Longest streak across all days (today counts if on track).
  let longestStreak = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (day.status === "untracked") continue;
    const isToday = i === days.length - 1;
    const isWin = isToday
      ? todayWithin && todayTracked
      : day.status === "win" || day.status === "saved";
    if (isWin) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 0;
    }
  }

  // Restore offer: the day currently breaking the streak, if it falls in the
  // active period and that period has saves left. Saves belong to their period
  // and lapse with it — once a new period starts, days broken in an earlier one
  // stay broken, and that period's unspent saves can't be used. (Days already
  // restored stay restored; only new restores are limited.)
  //
  // One day of grace: a period's last day isn't broken until it's over, by
  // which point the next period has begun, so the rule alone would make every
  // last day unrestorable. On the day after a period ends, its last day can
  // still be restored with that period's own saves.
  let restore = null;
  // The day the streak stops at, whether or not it can be restored, so the card
  // can say why there's no Restore button while the shields still show saves.
  let breakDay = null;
  if (breakingDate) {
    const breakPeriod = resolve(breakingDate);
    const inActivePeriod = !!activePeriod && breakPeriod.key === activePeriod.key;
    const inGrace =
      !inActivePeriod &&
      breakingDate === breakPeriod.end &&
      ymd(addDays(dayFromYmd(breakPeriod.end), 1)) === todayKey;
    breakDay = {
      date: breakingDate,
      period: { start: breakPeriod.start, end: breakPeriod.end },
      inActivePeriod,
    };
    const left = inActivePeriod || inGrace ? savesLeftIn(breakPeriod) : 0;
    if (left > 0) {
      restore = {
        date: breakingDate,
        savesLeft: left,
        savesTotal: savesForPeriod(breakPeriod.days),
        // Set only in the grace day, when the saves spent aren't the ones the
        // card's shields count — the confirmation has to name whose they are.
        fromPeriod: inGrace ? { start: breakPeriod.start, end: breakPeriod.end } : null,
        // What the streak becomes once this day is repaired: the run up to
        // today plus the day itself, joined to whatever run came before it
        // (which may hit another break the next offer will handle).
        streakAfter: streakThrough(days, breakingDate) + currentStreak + 1,
      };
    }
  }

  // Last 7 days (oldest→newest), padding history shorter than a week.
  const last7 = [];
  for (let n = 6; n >= 0; n--) {
    const key = ymd(addDays(today, -n));
    const entry = days.find((x) => x.ymd === key);
    if (!entry) {
      last7.push({ date: key, spent: 0, budget: 0, status: "none" });
    } else if (key === todayKey) {
      last7.push({
        date: key,
        spent: entry.spent,
        budget: entry.budget,
        status: todayTracked ? "today" : "untracked",
        within: todayWithin,
      });
    } else {
      // Normalise the field name to `date` so the client has a consistent key.
      last7.push({
        date: entry.ymd,
        spent: entry.spent,
        budget: entry.budget,
        status: entry.status,
      });
    }
  }

  // The active period's day-by-day picture (drives the tracker's daily views,
  // so the tracker judges each day exactly like the streak does).
  const periodDays = activePeriod
    ? days
        .filter((d) => d.periodKey === activePeriod.key)
        .map((d) => ({ date: d.ymd, spent: d.spent, budget: d.budget, status: d.status }))
    : [];

  // How far the period as a whole has gone past what it had to spend. Once
  // this is above zero the daily budget is negative and stays that way until
  // the period ends or more income lands — on a long period that can be
  // months, so the client warns instead of showing a meaningless $0/day.
  const periodSpent = activePeriod
    ? days.reduce((sum, d) => (d.periodKey === activePeriod.key ? sum + d.spent : sum), 0)
    : 0;
  const spendable = activePeriod ? grossFor(activePeriod) - activePeriod.savings : 0;
  const overspentBy = activePeriod
    ? Math.max(0, Math.round((periodSpent - spendable) * 100) / 100)
    : 0;
  // The same figure home stats call `leftToSpend`: what the period has left
  // after its savings target, today's spending included. The client divides it
  // by the days after today to get a daily budget that moves as you spend,
  // rather than the fixed one today was handed this morning.
  const leftToSpend = activePeriod
    ? leftToSpendOf({ ...moneyOf(activePeriod), spent: periodSpent, savings: activePeriod.savings })
    : 0;

  return {
    hasData: true,
    // Funded, not just "income logged" — a term cycle after the first has money
    // to spend without a single income row of its own, and gating on income
    // would sit an "add your income" empty state on top of a live budget.
    hasIncome: grossFor(activePeriod) > 0,
    overspentBy,
    leftToSpend,
    periodSavings: activePeriod?.savings ?? 0,
    period: periodInfo(activePeriod),
    periodStatus: status,
    currentStreak,
    longestStreak,
    today: {
      spent: todayEntry.spent,
      budget: todayTracked ? Math.max(0, todayEntry.budget) : 0,
      remaining: todayTracked ? todayEntry.budget - todayEntry.spent : 0,
      within: todayWithin,
    },
    savesLeftThisPeriod: savesLeftIn(activePeriod),
    restore,
    breakDay,
    last7,
    periodDays,
  };
}

/** Consecutive win/saved days immediately before `date`, skipping untracked. */
function streakThrough(days, date) {
  let run = 0;
  for (let i = days.findIndex((d) => d.ymd === date) - 1; i >= 0; i--) {
    const { status } = days[i];
    if (status === "untracked") continue;
    if (status !== "win" && status !== "saved") break;
    run += 1;
  }
  return run;
}

function startOfUtcToday() {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
}

/**
 * The streak exactly as GET /api/streak serves it, for a full user document.
 * Shared with the morning budget notification so it can't show a different
 * number from the home screen.
 */
export async function loadStreak(user, todayKey) {
  // Before the context is built, not alongside it — the loader reads the very
  // map this may write to. Recurring entries likewise have to be written before
  // the transactions are read, or a rent due today wouldn't reach the streak
  // until the next request.
  await ensureCurrentMonthSavings(user, todayKey);
  await ensureRecurringDue(user, todayKey);
  const [transactions, context] = await Promise.all([
    Transaction.find({ userId: user._id }).sort({ date: 1 }),
    loadPeriodContext(user, todayKey),
  ]);

  return computeStreak(transactions, user.restoredDays, todayKey, {
    mode: context.mode,
    savingsByMonth: context.savingsByMonth,
    periods: context.periods,
    terms: context.terms,
  });
}

/** GET /api/streak?today=YYYY-MM-DD */
export async function getStreak(req, res) {
  const today = resolveClientToday(req.query.today);
  if (!today) return res.status(400).json({ message: "Invalid today date" });
  res.json(await loadStreak(req.user, ymd(today)));
}

/** POST /api/streak/restore { date } -> spend a save to repair the breaking day. */
export async function restoreStreak(req, res) {
  const { date, today: requestedToday } = req.body;
  const restoreDate = parseYmd(date);
  const today = resolveClientToday(requestedToday);
  if (!restoreDate || !today || restoreDate > today) {
    return res.status(400).json({ message: "Invalid date" });
  }

  const todayKey = ymd(today);
  await ensureCurrentMonthSavings(req.user, todayKey);
  await ensureRecurringDue(req.user, todayKey);
  const [transactions, context] = await Promise.all([
    Transaction.find({ userId: req.user._id }).sort({ date: 1 }),
    loadPeriodContext(req.user, todayKey),
  ]);
  const config = {
    mode: context.mode,
    savingsByMonth: context.savingsByMonth,
    periods: context.periods,
    terms: context.terms,
  };
  const result = computeStreak(transactions, req.user.restoredDays, todayKey, config);

  // Only the day currently breaking the streak may be restored.
  if (!result.restore || result.restore.date !== date) {
    return res
      .status(400)
      .json({ message: "That day can't be restored right now." });
  }

  // $addToSet, not push-and-save: a double tap sends two requests that both
  // pass the check above against the same stale document, and saving each
  // copy stored the day twice.
  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $addToSet: { restoredDays: date } },
    { new: true, projection: { restoredDays: 1 } }
  );
  const restoredDays = updated?.restoredDays ?? [...req.user.restoredDays, date];

  res.json(computeStreak(transactions, restoredDays, todayKey, config));
}
