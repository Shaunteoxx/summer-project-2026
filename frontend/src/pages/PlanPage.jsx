import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeftRight, CalendarRange, Plus, Receipt } from "lucide-react";

import PageWrapper from "@/components/PageWrapper";
import AnimatedNumber from "@/components/AnimatedNumber";
import EmptyState from "@/components/EmptyState";
import LoadFailed from "@/components/LoadFailed";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchHomeStats, fetchStreak } from "@/api/endpoints";
import { cn, formatMoney, localToday } from "@/lib/utils";
import { CONTAINER, fitCss, stepBy } from "@/lib/fit";
import { addDaysYmd, formatDay, noWindowCopy } from "@/lib/period";
import { useBudgetPeriod } from "@/hooks/useBudgetPeriod";
import { useAddEntry, useOnLedgerChange } from "@/hooks/useAddEntry";
import { useTour } from "@/tour/TourProvider";
import { staggerContainer, fadeUp } from "@/animations/variants";
import { failureReason } from "@/lib/failure";

/**
 * Live planners driven by this period's real numbers (home stats + the streak's
 * canonical daily budget), so everything here matches the Home page exactly.
 */
export default function PlanPage() {
  const navigate = useNavigate();
  const { openAdd } = useAddEntry();
  const budgetPeriod = useBudgetPeriod();
  const [stats, setStats] = useState(null);
  const [streak, setStreak] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  // Home's pace verdict links here. Centre the card it was talking about rather
  // than dropping the reader at the top of the page to find it themselves —
  // and wait for the data, or we'd scroll to a skeleton and land in the wrong
  // place once the real content changes the page height.
  const { state: navState } = useLocation();
  const paceRef = useRef(null);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (navState?.focus !== "pace" || loading || !paceRef.current) return;
    paceRef.current.scrollIntoView({
      block: "center",
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [navState, loading, reduceMotion]);

  // Both or neither: every planner but the hero needs the streak's daily budget,
  // and a $0 stand-in would read as a real one.
  // `quiet` refreshes what's on screen without the skeleton: an entry saved
  // from the sheet over this page.
  const load = useCallback((how) => {
    const quiet = how === "quiet";
    if (!quiet) {
      setFailed(false);
      setLoading(true);
    }
    Promise.all([fetchHomeStats(localToday()), fetchStreak(localToday())])
      .then(([s, st]) => {
        setStats(s);
        setStreak(st);
      })
      .catch((err) => !quiet && setFailed(failureReason(err)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useOnLedgerChange(() => load("quiet"));

  const period = stats?.period ?? budgetPeriod.current;
  const noun = budgetPeriod.noun;
  const periodDays = period?.days ?? 0;
  const daysLeft = period?.daysLeft ?? 0; // incl. today
  const daysAfterToday = Math.max(0, daysLeft - 1);
  // How far into the period today is, 1-based — the equivalent of the old
  // day-of-month, but measured against the period rather than the calendar.
  const dayOfPeriod = periodDays - daysLeft + 1;

  // A term cycle is funded from the lump sum rather than by income logged
  // inside it; all four planners divide by this.
  const income = stats?.periodFunding ?? stats?.periodIncome ?? 0;
  const spentSoFar = stats?.periodExpenses ?? 0;
  const savings = stats?.periodSavings ?? 0;
  const todayBudget = streak?.today?.budget ?? 0;
  const spentToday = streak?.today?.spent ?? 0;
  const leftToday = todayBudget - spentToday;
  const spentBeforeToday = spentSoFar - spentToday;
  // In days and term mode there may be no window running at all, in which case
  // "no income" is a symptom rather than the problem.
  const noPeriod = !period;
  const noWindow = noWindowCopy(budgetPeriod.mode, budgetPeriod.status);
  // Nothing in the ledger for this window either way, so "your first entry" is
  // a fair thing to call the next one.
  const nothingLogged = spentSoFar <= 0;
  // Title case for a label — see design/COPY_CONVENTIONS.md.
  const titleNoun = noun === "period" ? "Period" : "Month";

  // Not on a visit that came here for the pace card: the tour would start by
  // scrolling away from the one thing the reader tapped through to see.
  useTour(
    "plan",
    !loading && !budgetPeriod.unknown && income > 0 && navState?.focus !== "pace"
  );

  return (
    <PageWrapper>
      <motion.div variants={fadeUp} initial="initial" animate="animate">
        <h1 className="text-title-lg">Plan</h1>
        {/* A forward frame, so the three "how am I doing" pages read as a set:
            Tracker is now, Stats is finished months, and Plan is what's still
            ahead. It used to describe its data source ("your real … numbers"),
            which said what it runs on but not what it's for. */}
        <p className="mt-1 text-[13px] text-ink-3">
          Look ahead — what today&apos;s spending leaves for the rest of your{" "}
          {noun}.
        </p>
      </motion.div>

      {loading || budgetPeriod.pending ? (
        /* Same shapes as the real content: a bare centred figure, then three
           cards. Skeletons sized to what they replace so nothing jumps. */
        <div className="mt-[22px]">
          <div className="flex flex-col items-center">
            <Skeleton className="h-[11px] w-36" />
            <Skeleton className="mt-2.5 h-10 w-40" />
            <Skeleton className="mt-3 h-3 w-56" />
          </div>
          <div className="mt-[26px] space-y-3">
            {[...Array(3)].map((_, i) => (
              <Card key={i}>
                <CardContent>
                  <Skeleton className="h-[15px] w-36" />
                  <Skeleton className="mt-3 h-[46px] w-full rounded-md" />
                  <Skeleton className="mt-4 h-[52px] w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : failed ? (
        <LoadFailed title="Couldn't Load Your Plan" reason={failed} onRetry={load} />
      ) : noPeriod && budgetPeriod.unknown ? (
        <LoadFailed
          title="Couldn't Load Your Budget Period"
          reason={budgetPeriod.failed}
          onRetry={budgetPeriod.refresh}
        />
      ) : income <= 0 ? (
        /* Three different situations reach `income <= 0`, and one button can't
           be honest about all of them.
           - No window at all (days or term mode, nothing started): income is 0
             because there is nowhere to put it. Logging money won't help; the
             fix is upstream, so this points at More rather than the sheet.
           - Nothing logged, ever: "your first entry" is true.
           - Expenses but no income yet: they have entries, so calling the next
             one their first would be wrong. It's income that's missing.

           Whichever it is, the button now *opens the sheet* rather than
           dropping the reader on the ledger with nothing open. It opens it on
           Income, too, which is what this page is missing and what the dock's
           + (which starts on Expense) wouldn't.

           `periodExpenses` is the only evidence this page holds about the
           ledger. Someone whose entries are all in an earlier period is
           greeted as a first-timer; that's a mild, rare wrong over fetching a
           count for the sake of a label. */
        <motion.div variants={fadeUp} initial="initial" animate="animate">
          {noPeriod ? (
            <EmptyState
              icon={CalendarRange}
              title={noWindow.title}
              body={
                budgetPeriod.status === "lapsed"
                  ? noWindow.body
                  : "These planners divide up a budget window. Set one up and they'll have something to work with."
              }
              action={
                <Button
                  className="mt-[22px] w-auto px-5"
                  onClick={() => navigate("/more", { state: { open: "period" } })}
                >
                  {noWindow.action}
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Receipt}
              title={nothingLogged ? "Nothing Logged Yet" : `No Income This ${titleNoun}`}
              body={
                nothingLogged
                  ? `Log what you've got coming in and these planners work out what you can spend today, and what that costs you tomorrow.`
                  : `You've logged what's going out, but not what's coming in. Add this ${noun}'s income and the planners below start working.`
              }
              action={
                <Button
                  className="mt-[22px] w-auto px-5"
                  onClick={() => openAdd("income")}
                >
                  <Plus aria-hidden="true" className="h-[17px] w-[17px]" />
                  {nothingLogged ? "Add Your First Entry" : "Add Income"}
                </Button>
              }
            />
          )}
        </motion.div>
      ) : (
        <motion.div
          variants={staggerContainer(0.12, 0.1)}
          initial="initial"
          animate="animate"
          className="mt-[22px]"
        >
          <div data-tour="plan.daily">
            <DynamicDailyHero
              income={income}
              savings={savings}
              spentSoFar={spentSoFar}
              daysAfterToday={daysAfterToday}
              noun={noun}
            />
          </div>
          <div className="mt-[26px] space-y-3">
            <div data-tour="plan.whatif">
              <WhatIfCard
                leftToday={leftToday}
                income={income}
                savings={savings}
                spentSoFar={spentSoFar}
                daysAfterToday={daysAfterToday}
                noun={noun}
              />
            </div>
            <div ref={paceRef} data-tour="plan.pace">
              <PaceForecastCard
                income={income}
                savings={savings}
                spentSoFar={spentSoFar}
                periodDays={periodDays}
                dayOfPeriod={dayOfPeriod}
                periodEndYmd={period?.end}
                daysAfterToday={daysAfterToday}
                todayBudget={todayBudget}
                noun={noun}
              />
            </div>
            <div data-tour="plan.goal">
              <GoalDailyCard
                income={income}
                savings={savings}
                spentBeforeToday={spentBeforeToday}
                daysLeft={daysLeft}
                noun={noun}
              />
            </div>
          </div>
        </motion.div>
      )}
    </PageWrapper>
  );
}

/* ── Shared bits ────────────────────────────────────────────────────── */

/** Card title. 15px/600 — the sheet-and-card size from the type scale. */
function CardHeading({ children }) {
  return (
    <h2 className="text-[15px] font-semibold tracking-[-0.015em]">{children}</h2>
  );
}

/**
 * One half of a card's result strip: a small ink-3 label over a 20px figure.
 * Two of these sit side by side above a hairline, which is how every planner
 * reports its answer.
 */
function Metric({ label, value, tone, fontSize }) {
  return (
    <div className="flex min-w-min flex-1 flex-col">
      <p className="text-xs text-ink-3">{label}</p>
      <p
        className={cn("num mt-auto whitespace-nowrap pt-1 text-[20px] font-medium", tone ?? "text-ink")}
        style={{ fontSize }}
      >
        {value}
      </p>
    </div>
  );
}

/**
 * Figures that share a row (ADR 0035: amounts are never cut). They shrink
 * together, from 20px down to 12px, until both fit side by side; past that the
 * second drops to its own line instead of running into the first.
 */
function MetricRow({ metrics, className }) {
  const fontSize = fitCss(metrics.map((m) => m.value).join(""), { max: 20, reserve: 16 });
  return (
    <div className={cn("flex flex-wrap gap-x-4 gap-y-3", className)} style={CONTAINER}>
      {metrics.map((m) => (
        <Metric key={m.label} {...m} fontSize={fontSize} />
      ))}
    </div>
  );
}

/**
 * A field label. The shared `Label` is 13px/500 ink-2, which is right above a
 * form field but shouts next to a 12px metric caption — these labels sit in
 * the same rows as those, so they take the same size and colour.
 */
function FieldLabel({ htmlFor, children }) {
  return (
    <Label htmlFor={htmlFor} className="mb-1.5 block text-xs font-normal text-ink-3">
      {children}
    </Label>
  );
}

/** −$4.50, not -$4.50. The spec's minus is U+2212, which aligns with the digits. */
const signed = (v) => (v < 0 ? `−${formatMoney(Math.abs(v))}` : formatMoney(v));

/** A money input with the currency sign set inside the field, per the spec. */
function MoneyInput({ id, value, onChange, placeholder, className }) {
  return (
    <div className="relative">
      <span
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base text-ink-3"
        aria-hidden="true"
      >
        $
      </span>
      <Input
        id={id}
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("pl-7", className)}
      />
    </div>
  );
}

/* ── 1. Dynamic Daily Budget ────────────────────────────────────────── */

/**
 * The hero is one unbreakable word, so past what 320px holds at 40px it steps
 * down a size at a time (the way Home's hero does) instead of running off the
 * screen. Anything that fits at 40px keeps it. Past the last step it breaks:
 * an amount is never cut (ADR 0035).
 */
function heroStep(text) {
  const size = stepBy(text, [[17, 24], [15, 28], [13, 34]], null);
  return size ? { fontSize: size } : undefined;
}

/**
 * Not a card. The spec puts this figure bare on the canvas at 40px, the same
 * treatment Home gives its hero — it's the answer the whole page exists to
 * give, so boxing it would file it alongside the three tools below it.
 *
 * The old version stacked a tinted gradient, a `blur-3xl` glow blob and a
 * border tint on a card, then listed income / savings / spent underneath. Those
 * three rows already live on Home's In / Out / Saved strip; what's load-bearing
 * here is the division, which the caption now states outright.
 */
export function DynamicDailyHero({ income, savings, spentSoFar, daysAfterToday, noun }) {
  const remaining = income - savings - spentSoFar;
  const lastDay = daysAfterToday === 0;
  // Everything spent so far — today included — is off the table; what's left
  // spreads over the days after today. Recalculates with every expense.
  const perDay = lastDay ? remaining : remaining / daysAfterToday;
  const over = perDay < 0;

  return (
    <motion.div variants={fadeUp} className="text-center">
      <p className="text-overline text-ink-3">
        {over
          ? `Past this ${noun}'s budget`
          : lastDay
            ? "Left for the rest of today"
            : "Dynamic Daily Budget"}
      </p>
      <p
        className={cn(
          "num-display mt-2 max-w-full break-words text-[40px] leading-[1.05]",
          over ? "text-negative" : "text-ink"
        )}
        style={heroStep(`${over ? "−" : ""}${formatMoney(over ? Math.abs(remaining) : perDay)}`)}
      >
        <AnimatedNumber
          value={over ? Math.abs(remaining) : perDay}
          prefix={over ? "−$" : "$"}
          decimals={2}
        />
      </p>
      <p className="mt-[7px] text-[12.5px] leading-relaxed text-ink-3">
        {over
          ? `You're ${formatMoney(
              Math.abs(remaining)
            )} past what this ${noun} had to spend. No daily budget until more income lands.`
          : lastDay
            ? `Last day of the ${noun} — this is what's left after your savings goal.`
            : `${formatMoney(remaining)} left ÷ ${daysAfterToday} ${
                daysAfterToday === 1 ? "day" : "days"
              }. Recalculates the moment you log anything.`}
      </p>
    </motion.div>
  );
}

/* ── 2. What-if purchase ────────────────────────────────────────────── */

export function WhatIfCard({ leftToday, income, savings, spentSoFar, daysAfterToday, noun }) {
  const [price, setPrice] = useState("");
  const p = Number(price) || 0;
  const show = price !== "" && p > 0;

  const afterToday = leftToday - p;
  const newDaily =
    daysAfterToday > 0 ? (income - savings - spentSoFar - p) / daysAfterToday : null;

  return (
    <motion.div variants={fadeUp}>
      <Card>
        <CardContent>
          <CardHeading>What If I Buy…</CardHeading>

          <div className="mt-3">
            <FieldLabel htmlFor="whatif-price">Price</FieldLabel>
            <MoneyInput
              id="whatif-price"
              value={price}
              onChange={setPrice}
              placeholder="35.00"
            />
          </div>

          {show && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
            >
              <MetricRow
                className="mt-3.5 border-t border-hairline pt-3.5"
                metrics={[
                  {
                    label: "Left for Today",
                    value: signed(afterToday),
                    tone: afterToday < 0 ? "text-negative" : "text-positive",
                  },
                  ...(newDaily !== null
                    ? [
                        {
                          label: "New Daily Budget",
                          value: `${signed(newDaily)}/day`,
                          tone: newDaily < 0 ? "text-negative" : undefined,
                        },
                      ]
                    : []),
                ]}
              />
              <p className="mt-3 text-[12px] leading-relaxed text-ink-3">
                {(newDaily !== null ? newDaily < 0 : afterToday < 0)
                  ? `This would put the ${noun} over budget.`
                  : afterToday < 0
                    ? `Over today's budget — the remaining ${daysAfterToday} ${
                        daysAfterToday === 1 ? "day absorbs" : "days absorb"
                      } it.`
                    : `Still comfortable — today and the rest of the ${noun} both stay in the black.`}
              </p>
            </motion.div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

/* ── 3. Pace & Forecast ─────────────────────────────────────────────── */

export function PaceForecastCard({
  income,
  savings,
  spentSoFar,
  periodDays,
  dayOfPeriod,
  periodEndYmd,
  daysAfterToday,
  todayBudget,
  noun,
}) {
  // Everything here is measured in days into the period, so it works the same
  // whether that period is a calendar month or an arbitrary span.
  const avgDaily = dayOfPeriod > 0 ? spentSoFar / dayOfPeriod : 0;
  const spendable = income - savings;
  const runwayDay =
    avgDaily > 0 ? dayOfPeriod + (spendable - spentSoFar) / avgDaily : Infinity;
  const projectedSaved = income - (spentSoFar + avgDaily * daysAfterToday);
  const lastsAllPeriod = !isFinite(runwayDay) || runwayDay >= periodDays;
  const meetsGoal = projectedSaved >= savings - 1e-9;
  // Turn "day N of the period" back into a real date for the runway label.
  const runwayYmd =
    periodEndYmd && isFinite(runwayDay)
      ? addDaysYmd(periodEndYmd, Math.floor(runwayDay) - periodDays)
      : null;

  // The same two numbers Home's pace bar uses, derived the same way: fill is
  // budget consumed, tick is where you'd be spending evenly. Ahead of the tick
  // is trouble. `dayOfPeriod - 1` is Home's `periodDays - daysLeft`.
  const spentPct = spendable > 0 ? Math.min((spentSoFar / spendable) * 100, 100) : 0;
  const elapsedPct =
    periodDays > 0 ? Math.min(((dayOfPeriod - 1) / periodDays) * 100, 100) : 0;

  return (
    <motion.div variants={fadeUp}>
      <Card>
        <CardContent>
          <CardHeading>Pace &amp; Forecast</CardHeading>

          {/* Same markup as HomePage's hero meter, so the two pages can't
              disagree about how far through the budget you are. */}
          <div className="relative mt-4 h-1 rounded-full bg-surface-3">
            <div
              className={cn(
                "h-full rounded-full",
                spentPct >= 100 ? "bg-negative" : "bg-ink"
              )}
              style={{ width: `${spentPct}%` }}
            />
            {periodDays > 0 && (
              <span
                className="absolute -top-1 h-3 w-[1.5px] rounded-full bg-ink-3"
                style={{ left: `${elapsedPct}%` }}
                aria-hidden="true"
              />
            )}
          </div>
          <div className="mt-2 flex justify-between text-xs text-ink-3">
            <span>{Math.round(spentPct)}% spent</span>
            <span>
              {Math.round(elapsedPct)}% of the {noun} gone
            </span>
          </div>

          <MetricRow
            className="mt-4 border-t border-hairline pt-3.5"
            metrics={[
              { label: "Spending / Day So Far", value: `${formatMoney(avgDaily)}/day` },
              {
                label: "Projected Saved",
                value: signed(projectedSaved),
                tone: meetsGoal ? "text-positive" : "text-negative",
              },
            ]}
          />

          <p className="mt-3 text-[12px] leading-relaxed text-ink-3">
            {meetsGoal
              ? `On pace to meet your ${formatMoney(savings)} savings goal.`
              : `${formatMoney(savings - projectedSaved)} short of your ${formatMoney(
                  savings
                )} goal at this pace — keeping to ${formatMoney(
                  todayBudget
                )}/day gets you back on plan.`}{" "}
            {lastsAllPeriod
              ? `Your budget lasts the whole ${noun}.`
              : runwayDay < dayOfPeriod
                ? "You're already past what it had to spend."
                : `At this pace it runs out around ${
                    runwayYmd ? formatDay(runwayYmd) : `day ${Math.floor(runwayDay)}`
                  }.`}
          </p>
        </CardContent>
      </Card>
    </motion.div>
  );
}

/* ── 4. Savings goal or daily cap ──────────────────────────────────────────── */

/**
 * Two views of one number: a savings target for the period, and the daily cap
 * that reaches it. Typing in either field recomputes the other, so the two can
 * never disagree — the previous version was two independent calculators that
 * could sit there showing contradictory answers at the same time.
 */
export function GoalDailyCard({ income, savings, spentBeforeToday, daysLeft, noun }) {
  const [goal, setGoal] = useState("");
  const [daily, setDaily] = useState("");

  const days = Math.max(daysLeft, 1);
  const dailyForGoal = (g) => (income - g - spentBeforeToday) / days;
  const goalForDaily = (d) => income - spentBeforeToday - d * days;

  // Clamp the derived side at zero: a negative daily cap isn't a smaller
  // number, it's an impossible plan, and the caption says so instead.
  const derive = (raw, fn, set) => {
    const n = Number(raw);
    set(raw === "" || !isFinite(n) ? "" : Math.max(fn(n), 0).toFixed(2));
  };

  const onGoal = (v) => {
    setGoal(v);
    derive(v, dailyForGoal, setDaily);
  };
  const onDaily = (v) => {
    setDaily(v);
    derive(v, goalForDaily, setGoal);
  };

  const g = Number(goal);
  const entered = goal !== "" && isFinite(g);
  const impossible = entered && dailyForGoal(g) < 0;
  const diff = entered && savings > 0 ? g - savings : 0;

  return (
    <motion.div variants={fadeUp}>
      <Card>
        <CardContent>
          <CardHeading>Savings Goal or Daily Cap</CardHeading>

          <div className="mt-3 flex items-end gap-2.5">
            <div className="min-w-0 flex-1">
              <FieldLabel htmlFor="goal-target">Save this {noun}</FieldLabel>
              <MoneyInput
                id="goal-target"
                value={goal}
                onChange={onGoal}
                placeholder={savings > 0 ? String(savings) : "300"}
              />
            </div>
            <span
              className="flex h-[46px] w-4 shrink-0 items-center justify-center text-ink-3"
              aria-hidden="true"
            >
              <ArrowLeftRight aria-hidden="true" className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <FieldLabel htmlFor="goal-daily">Spend at Most</FieldLabel>
              <MoneyInput
                id="goal-daily"
                value={daily}
                onChange={onDaily}
                placeholder="20"
              />
            </div>
          </div>

          <p
            className={cn(
              "mt-3 text-[12px] leading-relaxed",
              impossible ? "text-negative" : "text-ink-3"
            )}
          >
            {impossible
              ? "Not doable — you've already spent past that target."
              : entered
                ? `Over the ${days} ${days === 1 ? "day" : "days"} left, including today.${
                    diff > 0
                      ? ` ${formatMoney(diff)} tighter than your current target.`
                      : diff < 0
                        ? ` ${formatMoney(-diff)} looser than your current target.`
                        : ""
                  }`
                : `Type into either side. Spread over the ${days} ${
                    days === 1 ? "day" : "days"
                  } left, including today.`}
          </p>
        </CardContent>
      </Card>
    </motion.div>
  );
}
