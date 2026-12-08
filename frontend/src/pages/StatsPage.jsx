import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Plus, Receipt } from "lucide-react";
import PageWrapper from "@/components/PageWrapper";
import SpendingTabs from "@/components/SpendingTabs";
import AnimatedNumber from "@/components/AnimatedNumber";
import DailySpendingCard from "@/components/DailySpendingCard";
import EmptyState from "@/components/EmptyState";
import LoadFailed from "@/components/LoadFailed";
import { failureReason } from "@/lib/failure";
import SegmentPill from "@/components/SegmentPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  fetchAllSummaries,
  fetchLifetimeSavings,
  fetchTransactions,
} from "@/api/endpoints";
import { monthName, formatMoney, localToday, showsMinus, LOCALE } from "@/lib/utils";
import { roundMoney } from "@/lib/calc";
import { CONTAINER, figureUnits, fitText, stepBy } from "@/lib/fit";
import { formatDay } from "@/lib/period";
import { useBudgetPeriod } from "@/hooks/useBudgetPeriod";
import { useAddEntry, useLedgerVersion } from "@/hooks/useAddEntry";
import { useTextScale } from "@/hooks/useTextScale";
import { useChartColors } from "@/hooks/useChartColors";
import { useTour } from "@/tour/TourProvider";
import { fadeUp, staggerContainer, fadeScaleItem } from "@/animations/variants";

// The monthly bar chart carries recharts (~113KB gzipped), so it's split into
// its own chunk and lazy-loaded — recharts downloads when the History view
// mounts rather than sitting in the eager page chunk.
const StatsBarChart = lazy(() => import("@/components/StatsBarChart"));

/**
 * How far back the day-by-day calendar reaches. Nothing else on this page is
 * windowed like this: the bar chart and breakdown run on /summary aggregates
 * that reach back forever, and the headline figures on /summary/lifetime,
 * which reaches back just as far and stops only at the *near* end — the window
 * still running. The calendar is capped because it needs every transaction in
 * its span, and that request grows without limit as history does.
 */
const CALENDAR_MONTHS = 12;

/** First day of the earliest month with any activity, as YYYY-MM-DD. */
function historyStart(summaries) {
  if (summaries.length === 0) return null;
  // Summaries arrive oldest-first from /summary/all.
  const { year, month } = summaries[0];
  return `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

/**
 * The window the calendar covers: everything you've tracked, or the last
 * CALENDAR_MONTHS whole calendar months, whichever is shorter. Aligned to the
 * 1st because the calendar's pager steps a month at a time — a window starting
 * mid-month would open on a stub page.
 */
function calendarSpan(summaries, today) {
  const first = historyStart(summaries);
  if (!first) return null;
  const now = new Date(`${today}T00:00:00.000Z`);
  const floor = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (CALENDAR_MONTHS - 1), 1)
  )
    .toISOString()
    .slice(0, 10);
  const capped = first < floor;
  return { start: capped ? floor : first, end: today, capped };
}

/** A summary row's month as the "YYYY-MM" key the cycle list is grouped by. */
const monthKey = (s) => `${s.year}-${String(s.month + 1).padStart(2, "0")}`;

/** Last day of the calendar month a "YYYY-MM-DD" starts, in UTC. */
function lastDayOfMonth(ymd) {
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/**
 * `"YYYY-MM" -> what that month's share of an allowance was`, from the budget
 * period's cycle list.
 *
 * Only whole calendar months are taken. A term that starts mid-month has a
 * first cycle covering, say, 15–31 July while the summary row for July covers
 * all of it — charging the share against the whole month's spending would
 * count purchases made before the term began. That month keeps its own income,
 * which is where the lump sum usually landed anyway.
 */
function fundingByMonth(history = []) {
  const map = new Map();
  for (const cycle of history) {
    if (cycle?.funding == null || !cycle.start?.endsWith("-01")) continue;
    if (cycle.end !== lastDayOfMonth(cycle.start)) continue;
    map.set(cycle.start.slice(0, 7), cycle.funding);
  }
  return map;
}

export default function StatsPage() {
  const { openAdd } = useAddEntry();
  // An entry saved from the sheet over this page: the months move with it.
  const ledgerVersion = useLedgerVersion();
  const colors = useChartColors();
  const budgetPeriod = useBudgetPeriod();
  const [summaries, setSummaries] = useState([]);
  // The all-time tiles come from the server rather than being summed out of
  // the rows below: they stop at the window still running, and outside month
  // mode that window is not a calendar month, so no amount of dropping rows
  // from a per-month history gets to the same number.
  const [lifetime, setLifetime] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  // Why the month list didn't load. An empty list is "nothing tracked yet";
  // a failed request is not, and mustn't offer to add a first entry.
  const [failed, setFailed] = useState(false);
  // The calendar's own request. `failed` is why its transactions didn't load
  // (false while they did), kept apart from "no spending": a failed request
  // says nothing about the days. `loading` is a retry in flight; neither the
  // empty message nor the failure belongs on screen until it answers.
  const [calendar, setCalendar] = useState({ loading: false, failed: false });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [attempt, setAttempt] = useState(0);

  // The calendar needs the transactions themselves to show what a day went on,
  // so it fetches its whole window. `live` says whether the answer still has a
  // page to land on.
  const loadCalendar = (span, live) =>
    fetchTransactions({ start: span.start, end: span.end })
      .then((txns) => live() && setTransactions(txns))
      .catch((err) => live() && setCalendar((c) => ({ ...c, failed: failureReason(err) })));
  const [showAllMonths, setShowAllMonths] = useState(false);
  // "all" totals everything into one set of figures; "months" keeps the
  // per-month lens the page has always had.
  const [lens, setLens] = useState("all");

  const COLLAPSED_COUNT = 3;

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    // Its own request so a failure costs the four tiles, not the page.
    fetchLifetimeSavings(localToday())
      .then((figures) => !cancelled && setLifetime(figures))
      .catch(() => {});
    fetchAllSummaries()
      .then(async (rows) => {
        if (cancelled) return;
        setSummaries(rows);
        const span = calendarSpan(rows, localToday());
        if (!span) return;
        // Failing here costs the calendar, not the page.
        await loadCalendar(span, () => !cancelled);
      })
      .catch((err) => !cancelled && setFailed(failureReason(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [attempt, ledgerVersion]);

  // The same digits take twice the room at twice the text size, so a figure
  // counts as long as it prints, times the size the type is drawn at.
  const tilesRef = useRef(null);
  const textScale = useTextScale(tilesRef, `${loading}-${lens}`);

  const retryHistory = () => {
    setLoading(true);
    setCalendar({ loading: false, failed: false });
    setAttempt((n) => n + 1);
  };

  const retryTransactions = () => {
    const span = calendarSpan(summaries, localToday());
    if (!span) return;
    setCalendar({ loading: true, failed: false });
    loadCalendar(span, () => mounted.current).finally(
      () => mounted.current && setCalendar((c) => ({ ...c, loading: false }))
    );
  };

  // This list includes the month currently running, and that row is not like
  // the others: its rate divides money not yet spent by the month's budget, so
  // on day 2 it reads ~97%. For a finished month that figure is a real savings
  // rate; for this one it's a rate that will fall every time the reader buys
  // lunch. Same wording as Home and Tracker — "unspent so far", not "saved" —
  // so the one in-progress row stops claiming to be an outcome.
  const [todayYear, todayMonth] = (() => {
    const d = localToday().split("-");
    return [Number(d[0]), Number(d[1]) - 1];
  })();
  const isRunningMonth = (s) => s.year === todayYear && s.month === todayMonth;

  // A term pays for several months out of one lump sum, so every month after
  // the one it landed in has no income of its own. Read straight off
  // /summary/all — which is transaction-only and has never heard of terms —
  // those months each showed a large red deficit for spending that was funded
  // all along, and the month the money arrived showed a saving that was really
  // five other months' worth.
  //
  // /api/period already prices each cycle and is in context app-wide, so the
  // fix is a join here rather than term-awareness inside /summary/all, which
  // is a plain per-month history and several other screens read it as one.
  // The all-time tiles make the same swap server-side, in lib/lifetime.js.
  const funded = fundingByMonth(budgetPeriod.history);

  // One shape for the three places that judge a month: the rows, the chart and
  // the Per Month average. `budget` is what the month had to spend — its share
  // of an allowance where there is one, its own income otherwise — which is
  // the same figure Home and Tracker show for that month.
  const months = summaries.map((s) => {
    const funding = funded.get(monthKey(s)) ?? null;
    const budget = funding ?? s.totalIncome;
    const saved = roundMoney(budget - s.totalExpenses);
    return {
      ...s,
      funding,
      budget,
      saved,
      // Cycles of a *finished* term come back unpriced: loadPeriodContext only
      // costs the term containing today. So a month can be known to belong to
      // a term without its share being known. Say that, rather than printing a
      // deficit the reader never had. Outside term mode a month with spending
      // and no income really is a deficit, and keeps its red figure.
      unpriced:
        funding == null && s.totalIncome === 0 && budgetPeriod.mode === "term",
      percent: budget > 0 ? Math.round((saved / budget) * 100) : 0,
    };
  });

  // Months whose figures mean something. An unpriced one would otherwise enter
  // the average as a flat 0%, which is not a bad month — it's an unknown one.
  const judged = months.filter((m) => !m.unpriced);

  const data = months.map((m) => ({
    label: `${monthName(m.month).slice(0, 3)} ${String(m.year).slice(2)}`,
    Saved: Math.max(m.saved, 0),
    Spent: m.totalExpenses,
  }));

  // Headline insights across the tracked history.
  const monthsTracked = summaries.length;
  // The mean of each month's rate — every month counts equally, so a $50 month
  // weighs as much as a $2,000 one. Deliberately not the same number as the
  // all-time rate below, which is why they're labelled apart.
  //
  // Each rate divides by that month's budget, which is its income in month and
  // days mode and its share of the allowance in term mode. Reading income for
  // every month made this tile meaningless under a term — the mean of one 85%
  // month and five 0% ones — because five of the six had no income to divide
  // by. It is the same number as before wherever no allowance is in play.
  //
  // But be honest about the edge: this list includes the *running* month, and
  // its row reads "77% saved" on day 18 for the same reason Home's tile used
  // to — most of that money is still earmarked. Home now derives "Unspent So
  // Far" from its budget-denominated pace bar instead. The open question is
  // whether the in-progress row should be labelled apart from the finished
  // ones.
  const avgSavingsRate = judged.length
    ? Math.round(judged.reduce((acc, m) => acc + m.percent, 0) / judged.length)
    : 0;

  const tileFigures =
    lens === "all"
      ? [lifetime?.earned, lifetime?.spent, lifetime?.saved].map((v) => formatMoney(v ?? 0))
      : [`${Number(avgSavingsRate ?? 0).toLocaleString(LOCALE)}%`];
  const tilesWide = tileFigures.some((text) => text.length * textScale > 11);


  const historySpan = calendarSpan(summaries, localToday());

  // The all-time tiles used to sum the running window in and carry a caveat
  // saying so. Naming it wasn't enough: with one month tracked the tiles *were*
  // the running month, so "Total Saved" read like an achievement on day 2 and
  // the rate sat near 100% precisely when it knew least. They now stop at the
  // day before the current window opens, and say where they stop — the same
  // line on all four, because Earned and Spent stop there too and a tile whose
  // three neighbours disagree with it is worse than one caveat repeated.
  const settledThrough = lifetime?.through
    ? `Up to ${formatDay(lifetime.through, { withYear: true, shortYear: true })}`
    : undefined;

  // Summaries arrive oldest-first; show the breakdown newest-first, collapsed
  // to the most recent few until the user asks to see all months.
  const monthsNewestFirst = [...months].reverse();
  const visibleMonths = showAllMonths
    ? monthsNewestFirst
    : monthsNewestFirst.slice(0, COLLAPSED_COUNT);

  useTour("history", !loading && data.length > 0);

  return (
    <PageWrapper>
      {/* The History half of the spending surface — the same switch the Tracker
          carries, so this reads as one of two views rather than a separate
          page you had to dig out of the More menu. */}
      <motion.div variants={fadeUp} initial="initial" animate="animate">
        <SpendingTabs />
      </motion.div>

      <motion.div
        variants={fadeUp}
        initial="initial"
        animate="animate"
        className="mt-6"
      >
        <h1 className="text-title-lg">All Months</h1>
        <p className="mt-1 text-[13px] text-ink-3">
          Savings vs spending across every month you've tracked.
        </p>
      </motion.div>

      <div className="mt-5">
        {loading ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Card>
                <CardContent className="space-y-2 p-4">
                  <Skeleton className="h-7 w-12" />
                  <Skeleton className="h-3 w-20" />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-2 p-4">
                  <Skeleton className="h-7 w-12" />
                  <Skeleton className="h-3 w-20" />
                </CardContent>
              </Card>
            </div>
            <Card>
              <CardContent className="p-4">
                <Skeleton className="h-[180px] w-full" />
              </CardContent>
            </Card>
          </div>
        ) : failed ? (
          <LoadFailed
            title="Couldn't Load Your History"
            reason={failed}
            onRetry={retryHistory}
          />
        ) : data.length === 0 ? (
          /* Was a bare card with no icon and, alone among the app's empty
             states, no action at all — on a page you can only reach by asking
             for it, which makes arriving at a dead end worse. It also named the
             absence rather than what the page is for. */
          <EmptyState
            icon={Receipt}
            title="No Months to Compare Yet"
            body="Log a few entries and this fills in on its own — every month you've tracked, side by side."
            action={
              <Button
                className="mt-[22px] w-auto px-5"
                onClick={() => openAdd("income")}
              >
                <Plus aria-hidden="true" className="h-[17px] w-[17px]" />
                Add Your First Entry
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            {/* Which lens the headline figures use. The chart and breakdown
                below are per-month by nature and stay put. */}
            <motion.div variants={fadeUp} initial="initial" animate="animate">
              <div
                className="relative grid grid-cols-2 gap-0.5 rounded-md bg-surface-2 p-[3px]"
                role="group"
                aria-label="Headline figures"
                data-tour="history.lens"
              >
                <SegmentPill index={lens === "all" ? 0 : 1} count={2} />
                <LensTab
                  active={lens === "all"}
                  onClick={() => setLens("all")}
                  label="All Time"
                  hint="Your finished windows"
                />
                <LensTab
                  active={lens === "months"}
                  onClick={() => setLens("months")}
                  label="Per Month"
                  hint="Month by month"
                />
              </div>
            </motion.div>

            {/* Headline insights */}
            <motion.div
              key={lens}
              variants={staggerContainer(0.1, 0.05)}
              initial="initial"
              animate="animate"
              // Two across until an amount is too wide for half the row, then
              // one (ADR 0035: amounts are never cut). At 320px a tile has
              // room for about eleven characters at 16px.
              ref={tilesRef}
              className={`grid gap-3 text-[16px] ${tilesWide ? "grid-cols-1 [&_.tile-value]:break-words" : "grid-cols-2"}`}
              data-tour="history.tiles"
            >
              {lens === "all" ? (
                <>
                  <StatTile
                    textScale={textScale}
                    label="Total Earned"
                    value={lifetime?.earned ?? 0}
                    money
                    hint={settledThrough}
                  />
                  <StatTile
                    textScale={textScale}
                    label="Total Spent"
                    value={lifetime?.spent ?? 0}
                    money
                    hint={settledThrough}
                  />
                  <StatTile
                    textScale={textScale}
                    label="Total Saved"
                    value={lifetime?.saved ?? 0}
                    money
                    accent
                    hint={settledThrough}
                  />
                  <StatTile
                    textScale={textScale}
                    label="Savings Rate"
                    value={lifetime?.rate ?? 0}
                    suffix="%"
                    accent
                    hint={settledThrough}
                    // Named apart from "Average month" so the two rates
                    // disagreeing reads as two questions, not a bug.
                  />
                </>
              ) : (
                <>
                  <StatTile
                    textScale={textScale}
                    label={monthsTracked === 1 ? "Month Tracked" : "Months Tracked"}
                    value={monthsTracked}
                  />
                  <StatTile
                    textScale={textScale}
                    label="Average Month"
                    value={avgSavingsRate}
                    suffix="%"
                    accent
                    hint="Each month counts once"
                  />
                </>
              )}
            </motion.div>

          <motion.div variants={fadeUp} initial="initial" animate="animate" data-tour="history.chart">
            <Card>
              <CardContent className="p-4 pl-1">
                {/* Decoration: the Monthly Breakdown list below carries every
                    figure, and the chart's axis and legend text is noise. */}
                <div className="h-[180px]" aria-hidden="true">
                  <Suspense
                    fallback={
                      <div className="h-full w-full animate-pulse rounded-md bg-surface-2" />
                    }
                  >
                    <StatsBarChart data={data} colors={colors} />
                  </Suspense>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Every day you've tracked. No budgets here on purpose: this spans
              months with different targets, so a verdict would have to pick one
              to judge against. The Tracker does that job for one period. */}
          {historySpan && calendar.loading ? (
            <Card data-testid="calendar-loading">
              <CardContent className="p-4">
                <Skeleton className="h-[260px] w-full" />
              </CardContent>
            </Card>
          ) : historySpan && calendar.failed ? (
            <LoadFailed
              title="Couldn't Load Your Daily Spending"
              reason={calendar.failed}
              onRetry={retryTransactions}
            />
          ) : historySpan && (
            <DailySpendingCard
              transactions={transactions}
              period={historySpan}
              // Says which it is: claiming "every day" while showing a capped
              // window would quietly misrepresent a gap as a month with no
              // spending. The totals above still cover everything.
              subtitle={
                historySpan.capped
                  ? `The last ${CALENDAR_MONTHS} months`
                  : "Every day you've tracked"
              }
              emptyMessage="No spending logged yet. Add an expense on the Transactions page to see your daily pattern."
            />
          )}

          {/* Per-month breakdown */}
          <motion.div variants={fadeUp} initial="initial" animate="animate">
            {/* A heading, not an overline. It's the last section of a long
                page and the only one that isn't self-titling — the chart and
                the calendar both head themselves — so at 11px grey it read as
                a caption on the card above it. text-title matches Account
                Activity, the app's other card-external section heading, and
                title case follows from no longer being CSS-uppercased. */}
            <h2 className="px-0.5 text-title">Monthly Breakdown</h2>
            {/* Named once here rather than on every row, which would repeat
                the same words a dozen times down a narrow column. Worth naming
                at all because the denominator isn't the same for every row: a
                month funded by a lump sum banked earlier divides by its share
                of that allowance, which is what Home and Tracker show for it,
                while an ordinary month divides by the income it took in. */}
            <p className="mb-2.5 mt-0.5 px-0.5 text-[12px] text-ink-3">
              Percentages are of that month&apos;s income, or of its share of an
              allowance.
            </p>
            <Card>
              <CardContent className="p-2">
                <ul>
                  <AnimatePresence initial={false}>
                    {visibleMonths.map((m) => {
                      const positive = m.saved >= 0;
                      return (
                        <motion.li
                          key={`${m.year}-${m.month}`}
                          layout
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.25 }}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-hairline px-4 py-[13px] last:border-b-0"
                        >
                          <div className="min-w-0 flex-1 basis-[8rem]">
                            <p className="text-[15px] font-medium tracking-[-0.01em]">
                              {monthName(m.month)} {m.year}
                            </p>
                            <p className="num mt-0.5 text-meta text-ink-3">
                              {/* A funded month names its share rather than the
                                  income it never took in: from the second cycle
                                  on, "+$0.00 in" was true and useless.

                                  Each half is one unbreakable unit. Left to
                                  itself the line broke after the minus sign at
                                  320px — "· −" ending one line and "$1,256.14
                                  out" starting the next — which reads as a
                                  stray dash rather than as a negative amount.
                                  The separator trails the first half rather
                                  than leading the second, so a wrap leaves
                                  "… allowance ·" and starts the new line on
                                  the amount. */}
                              <span className="inline-block w-max max-w-full whitespace-normal break-words">
                                {m.funding != null
                                  ? `${formatMoney(m.funding)} allowance`
                                  : `+${formatMoney(m.totalIncome)} in`}{" "}
                                ·
                              </span>{" "}
                              <span className="inline-block w-max max-w-full whitespace-normal break-words">
                                −{formatMoney(m.totalExpenses)} out
                              </span>
                            </p>
                          </div>
                          <div className="ml-auto max-w-full shrink-0 break-words text-right">
                            {/* A month inside a term whose share we can't price
                                — see `unpriced` above. A red deficit would be
                                the artefact of an allowance this view can't
                                see, so state what is actually known. */}
                            {m.unpriced ? (
                              <p className="text-meta text-ink-3">
                                From your allowance
                              </p>
                            ) : (
                              <>
                                <p
                                  className={`num text-[15px] font-medium ${
                                    positive ? "text-positive" : "text-negative"
                                  }`}
                                >
                                  {positive ? "+" : "−"}
                                  {formatMoney(Math.abs(m.saved))}
                                </p>
                                <p className="num mt-0.5 text-meta text-ink-3">
                                  {/* Three readings, because one sentence
                                      can't carry them. Nothing to divide by is
                                      a fact, not a 0% wipe-out. A month that
                                      went past its budget is "47% over", not
                                      "−47% saved" — a negative quantity of
                                      saving is not a thing, and judging months
                                      against a share rather than against
                                      income makes an overspend a normal
                                      outcome rather than a rarity. */}
                                  {m.budget === 0
                                    ? "No income logged"
                                    : positive
                                      ? `${m.percent}% ${
                                          isRunningMonth(m) ? "unspent so far" : "saved"
                                        }`
                                      : `${Math.abs(m.percent)}% over`}
                                </p>
                              </>
                            )}
                          </div>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>

                {monthsNewestFirst.length > COLLAPSED_COUNT && (
                  <button
                    type="button"
                    onClick={() => setShowAllMonths((v) => !v)}
                    aria-expanded={showAllMonths}
                    className="mt-1 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-sm px-3 py-2.5 text-[13px] font-semibold text-ink-2 transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showAllMonths
                      ? "Show Less"
                      : `See all ${monthsNewestFirst.length} months`}
                    <ChevronDown aria-hidden="true"
                      className={`h-4 w-4 transition-transform ${
                        showAllMonths ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                )}
              </CardContent>
            </Card>
          </motion.div>
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

export function LensTab({ active, onClick, label, hint }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`relative rounded-[9px] px-1 py-2 text-center transition-colors duration-base ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        active
          ? "font-semibold text-ink"
          : "text-ink-3 hover:text-ink-2 active:opacity-60"
      }`}
    >
      <span className="line-clamp-2 block text-[13px] hyphens-auto break-words">{label}</span>
      {/* ink-3 on the dark selected pill is 4.30:1, so it steps up there. */}
      <span className={`line-clamp-2 block text-[12px] hyphens-auto break-words ${active ? "text-ink-2" : "text-ink-3"}`}>{hint}</span>
    </button>
  );
}

/**
 * Two of these sit side by side on a 375px phone, so a long total has to shrink
 * rather than spill. "$4,820.50" is about as much as fits at the base size;
 * a year of allowance can reach six figures on the all-time lens. The step is
 * the largest size a figure takes: in a narrower tile fitText shrinks it
 * further, never under 12px (ADR 0035).
 */
const valueSize = (text) =>
  stepBy(text, [[12, ["text-base", "1rem"]], [10, ["text-lg", "1.125rem"]], [9, ["text-xl", "1.25rem"]]], ["text-2xl", "1.5rem"]);

export function StatTile({ label, value, money, suffix, accent, hint, textScale = 1 }) {
  // Mirrors what AnimatedNumber will render, so the size is picked from the
  // final string rather than from the value's magnitude. Same pinned locale it
  // uses — this string is only measured, never shown, so an unpinned locale
  // wouldn't be visible here, but it would be the wrong thing to copy.
  const decimals = money ? 2 : 0;
  const rendered = `${money ? "$" : ""}${Number(value).toLocaleString(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${suffix ?? ""}`;

  // ADR 0041: below zero an accented figure is red and loses the green. A value
  // that prints as zero is zero.
  const under = accent && showsMinus(value, decimals);
  const green = accent && !under;
  const [sizeClass, size] = valueSize(rendered);

  return (
    <motion.div variants={fadeScaleItem}>
      <Card className={`h-full ${green ? "bg-positive/[0.06]" : ""}`}>
        <CardContent className="p-4" style={CONTAINER}>
          <p
            className={`tile-value font-semibold tracking-tight ${sizeClass} ${
              under ? "text-negative" : green ? "text-positive" : ""
            }`}
            // 0.62em a character: a semibold figure is wider than fitText's usual.
            style={fitText("tile", figureUnits(rendered), size, { min: "0.75rem", em: 0.62 * textScale })}
          >
            <AnimatedNumber
              value={value}
              prefix={money ? "$" : undefined}
              decimals={decimals}
              suffix={suffix}
            />
          </p>
          <p className="mt-1 text-meta text-ink-2">{label}</p>
          {hint && (
            <p className="mt-0.5 text-[12px] leading-tight text-ink-2">
              {hint}
            </p>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}
