import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, Shield } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import BottomSheet from "@/components/BottomSheet";
import SpendingCalendar from "@/components/SpendingCalendar";
import { useChartColors } from "@/hooks/useChartColors";
import { useCategories } from "@/hooks/useCategories";
import CategoryIcon from "@/components/CategoryIcon";
import EntryAmount, { NAME_ROOM } from "@/components/EntryAmount";
import { useTextScale } from "@/hooks/useTextScale";
import { CONTAINER, fitBesideCss, fitPairCss, textWidth } from "@/lib/fit";
import { cn, countedAmount, formatMoney, localToday } from "@/lib/utils";
import {
  formatDay,
  formatMonthLabel,
  formatPeriodLabel,
  periodDayList,
} from "@/lib/period";
import { fadeUp } from "@/animations/variants";

const VIEW_KEY = "spendingView";
// Beyond this, a single grid gets unwieldy (a 100-day period is 15 rows), so
// the calendar splits into one page per calendar month.
const PAGE_ABOVE_DAYS = 45;

/**
 * Split a period's days into calendar pages. Short periods stay on one page —
 * including ones that straddle a month boundary, which read fine in a single
 * grid and keep the whole period visible at a glance.
 */
function buildCalendarPages(days) {
  if (days.length <= PAGE_ABOVE_DAYS) {
    return [{ key: "all", label: null, days }];
  }
  const byMonth = new Map();
  for (const d of days) {
    const key = d.ymd.slice(0, 7);
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(d);
  }
  return [...byMonth.entries()].map(([key, monthDays]) => ({
    key,
    label: formatMonthLabel(monthDays[0].ymd),
    days: monthDays,
  }));
}

// The bar+line chart carries recharts (~113KB gzipped), so it's split into its
// own chunk and loaded only when the reader opens the Chart view. The
// calendar-and-donuts default never downloads it.
const DailySpendingChart = lazy(() => import("./DailySpendingChart"));

/**
 * Daily spending tracker for a span of days, as a calendar (default) or a bar
 * chart. Each day is judged against its own rolling budget from the streak —
 * (income − savings target − spent so far) ÷ days left — so a red day here
 * always matches a broken day in the streak, and today's budget is the same
 * number the home page shows.
 *
 * The span can be any length and can straddle a month boundary, so the grid is
 * built from its own date range rather than a calendar month.
 *
 * Budgets are optional. Leave `periodDays` empty (or `income` at 0) and every
 * verdict switches off together — no tints, no budget line, no legend, no
 * per-day budget in the detail sheet — leaving a plain record of what was
 * spent. /stats uses it that way: it spans months with different budgets, and
 * a verdict there would have to pick one to judge against. Day amounts fall
 * back to the transactions themselves, so they stay correct either way.
 */
export default function DailySpendingCard({
  transactions = [],
  income = 0,
  // What the window's money is called. "income" everywhere except term mode,
  // where it came from a lump sum months back rather than this month's ledger.
  budgetNoun = "income",
  period,
  periodDays = [],
  todayBudget = 0,
  subtitle,
  // Default speaks for the Tracker, which is the only caller that doesn't pass
  // its own — and which carries the + button this points at. Stats supplies a
  // message of its own, since nothing can be added from there.
  emptyMessage = "No spending logged yet this period. Tap + to add an expense and your daily pattern starts here.",
}) {
  const colors = useChartColors();
  const { getCategory } = useCategories();
  const [view, setView] = useState(
    () => localStorage.getItem(VIEW_KEY) || "calendar"
  );
  // The day whose sheet is open, and the day picked on the calendar.
  const [sheetDay, setSheetDay] = useState(null);
  const [picked, setPicked] = useState(null);
  const [page, setPage] = useState(null);

  const todayYmd = localToday();

  // Entries grouped by UTC calendar day — transaction dates are stored at UTC
  // midnight, so the ISO prefix matches the streak's day keys exactly. Income
  // is kept apart: it never counts toward a day's spending or its verdict, it
  // only marks the day and gets listed in the day's sheet.
  const [txnsByDay, incomeByDay] = useMemo(() => {
    const expenses = new Map();
    const income = new Map();
    for (const t of transactions) {
      const map = t.type === "expense" ? expenses : t.type === "income" ? income : null;
      if (!map) continue;
      const key = String(t.date).slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    return [expenses, income];
  }, [transactions]);

  const budgetByDay = new Map(periodDays.map((d) => [d.date, d]));
  const budgetsAvailable = income > 0 && periodDays.length > 0;

  const days = [];
  let totalSpent = 0;
  let elapsed = 0;
  periodDayList(period).forEach((key) => {
    const entry = budgetByDay.get(key);
    const txns = txnsByDay.get(key) ?? [];
    const incomeTxns = incomeByDay.get(key) ?? [];
    const amount = entry
      ? entry.spent
      : txns.reduce((sum, t) => sum + countedAmount(t), 0);
    totalSpent += amount;
    const isFuture = key > todayYmd;
    if (!isFuture) elapsed += 1;
    const date = new Date(`${key}T00:00:00.000Z`);
    // Clamp negative budgets (overspent periods) to 0: any spend is then over.
    const budget =
      budgetsAvailable && entry && !isFuture ? Math.max(0, entry.budget) : null;
    days.push({
      ymd: key,
      day: date.getUTCDate(),
      amount,
      budget,
      over: budget !== null && amount > budget + 1e-9,
      // Restores live in the streak, not in the ledger. Without this a
      // restored day stayed red here while Home showed it repaired.
      restored: budget !== null && entry.status === "saved",
      isToday: key === todayYmd,
      isFuture,
      txns,
      incomeTxns,
      earned: incomeTxns.reduce((sum, t) => sum + t.amount, 0),
    });
  });
  const avgPerDay = elapsed > 0 ? totalSpent / elapsed : 0;
  const hasSpending = totalSpent > 0;
  const anyOver = days.some((d) => d.over && !d.restored);
  const anyRestored = days.some((d) => d.restored);
  // Future days can't be opened, so the calendar doesn't mark them either.
  const anyIncome = days.some((d) => d.earned > 0 && !d.isFuture);

  // Calendar paging. `page` stays null until the user moves, so the view
  // follows today by default and survives the period changing underneath it.
  const pages = buildCalendarPages(days);
  const paginated = pages.length > 1;
  const todayPage = Math.max(
    0,
    pages.findIndex((p) => p.days.some((d) => d.isToday))
  );
  const activePage = Math.min(page ?? todayPage, pages.length - 1);
  const shownDays = pages[activePage]?.days ?? [];
  const pageSpent = shownDays.reduce((sum, d) => sum + d.amount, 0);

  // Today until a day is tapped, so the strip is there from the start (no jump
  // on the first tap) showing the day most often asked about. A page without the
  // selected day has no strip.
  const selectedYmd = picked ?? todayYmd;
  const stripDay = shownDays.find((d) => d.ymd === selectedYmd && !d.isFuture);

  const switchView = (v) => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };

  return (
    <motion.div variants={fadeUp} initial="initial" animate="animate">
      {/* Below 340px the card takes some of the page's margin: seven 44px days
          don't fit otherwise. */}
      <Card className="max-[339px]:-mx-2.5">
        <CardContent className="px-[18px] py-5">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
            {/* The title takes what the amounts leave, down to its longest word;
                past that the amounts drop to their own line. */}
            <div className="flex-1 basis-0">
              <h2 className="text-[15px] font-semibold tracking-[-0.015em]">Daily Spending</h2>
              <p className="mt-0.5 text-[12px] text-ink-3">
                {subtitle ?? formatPeriodLabel(period)}
              </p>
            </div>
            <div className="ml-auto max-w-full shrink-0 text-right">
              <p className="num break-words text-[19px] font-medium leading-none">
                {formatMoney(totalSpent)}
              </p>
              <p className="num mt-1 break-words text-[12px] text-ink-3">
                {formatMoney(avgPerDay)}/day avg
              </p>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-3">
            <div
              className="flex gap-0.5 rounded-md bg-surface-2 p-[3px]"
              role="group"
              aria-label="Daily spending view"
            >
              <ViewToggle
                active={view === "calendar"}
                onClick={() => switchView("calendar")}
                icon={CalendarDays}
                label="Calendar view"
              />
              <ViewToggle
                active={view === "chart"}
                onClick={() => switchView("chart")}
                icon={BarChart3}
                label="Chart view"
              />
            </div>
            {budgetsAvailable && (
              <p className="num text-[12px] text-ink-3">
                Today's budget{" "}
                <span className="font-medium text-ink">
                  {formatMoney(todayBudget)}
                </span>
              </p>
            )}
          </div>

          <p className="mt-2 text-[12px] leading-relaxed text-ink-3">
            {view === "chart"
              ? "Tap above a bar for a summary, or tap the bar for that day's transactions."
              : "Tap a day to see its spending."}
          </p>

          {hasSpending ? (
            <>
              {/* One pager for both views, so switching keeps your place. */}
              {paginated && (
                <PagePicker
                  label={pages[activePage]?.label}
                  spent={pageSpent}
                  index={activePage}
                  count={pages.length}
                  onChange={setPage}
                />
              )}
              {view === "calendar" ? (
                <div className={paginated ? "mt-2.5" : "mt-4"}>
                  <SpendingCalendar
                    days={shownDays}
                    budgetsAvailable={budgetsAvailable}
                    selectedYmd={selectedYmd}
                    onSelectDay={(day) => setPicked(day.ymd)}
                  />
                  <div aria-live="polite">
                    {stripDay && (
                      <DayStrip
                        day={stripDay}
                        // No streak figures at all isn't "no budget": say nothing.
                        budgetsKnown={periodDays.length > 0}
                        withYear={stripDay.ymd.slice(0, 4) !== todayYmd.slice(0, 4)}
                        onOpen={() => setSheetDay(stripDay)}
                      />
                    )}
                  </div>
                </div>
              ) : (
                // One name for the whole SVG: its bars have no per-day text, and
                // the Calendar view is the text equivalent.
                <div
                  role="img"
                  aria-label="Daily spending bar chart. Switch to Calendar view for each day's figures."
                  className={paginated ? "mt-2.5 h-52" : "mt-4 h-52"}
                >
                  <Suspense
                    fallback={
                      <div className="h-full w-full animate-pulse rounded-md bg-surface-2" />
                    }
                  >
                    <DailySpendingChart
                      days={shownDays}
                      colors={colors}
                      todayYmd={todayYmd}
                      budgetsAvailable={budgetsAvailable}
                      onSelectDay={setSheetDay}
                    />
                  </Suspense>
                </div>
              )}

              {/* Legend / context */}
              <div className="mt-4 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-hairline pt-3.5 text-[12px] text-ink-3">
                {budgetsAvailable &&
                  (view === "chart" ? (
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-0 w-4 border-t-2 border-dashed"
                        style={{ borderColor: colors.primary }}
                      />
                      Daily Budget
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <span className="h-[9px] w-[9px] rounded-[3px] border border-positive bg-positive/20" />
                      Within Budget
                    </span>
                  ))}
                {anyOver && (
                  <span className="flex items-center gap-1.5">
                    <span className="h-[9px] w-[9px] rounded-[3px] border border-negative bg-negative/20" />
                    Over Budget
                  </span>
                )}
                {view === "calendar" && anyRestored && (
                  <span className="flex items-center gap-1.5">
                    <span className="hatch-restored h-[9px] w-[9px] rounded-[3px] border border-positive bg-positive/20" />
                    Restored
                  </span>
                )}
                {view === "calendar" && anyIncome && (
                  <span className="flex items-center gap-1.5">
                    <span className="h-[5px] w-[5px] rounded-full bg-ink-2" />
                    Income Logged
                  </span>
                )}
              </div>
              {budgetsAvailable && (
                <p className="mt-2.5 text-[12px] leading-relaxed text-ink-3">
                  Your budget adapts daily: remaining {budgetNoun} after
                  savings ÷ days left.
                </p>
              )}
            </>
          ) : (
            <div className="flex h-40 items-center justify-center px-6 text-center text-[13px] leading-relaxed text-ink-3">
              {emptyMessage}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Day detail sheet */}
      <BottomSheet
        open={!!sheetDay}
        onClose={() => setSheetDay(null)}
        title={sheetDay ? formatDay(sheetDay.ymd, { withYear: true }) : ""}
      >
        {sheetDay && (
          <div className="pb-2">
            <DayFigures spent={sheetDay.amount} budget={sheetDay.budget} />

            {sheetDay.budget !== null && (
              <p
                className={cn(
                  "mt-2.5 flex items-center gap-1.5 text-[13px] font-medium",
                  sheetDay.over && !sheetDay.restored ? "text-negative" : "text-positive"
                )}
              >
                {/* A restored day still went over, so it keeps the figure — the
                    restore changed the streak, not what was spent. The shield is
                    the one Home's week strip uses for the same day. */}
                {sheetDay.restored && <Shield className="h-3.5 w-3.5" aria-hidden="true" />}
                {sheetDay.restored
                  ? `Restored · ${formatMoney(sheetDay.amount - sheetDay.budget)} Over Budget`
                  : sheetDay.over
                    ? `${formatMoney(sheetDay.amount - sheetDay.budget)} Over Budget`
                    : "Within Budget"}
              </p>
            )}

            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto overscroll-contain">
              {sheetDay.txns.length > 0 ? (
                sheetDay.txns.map((t) => (
                  <DayEntry key={t._id} entry={t} category={getCategory(t.category)} />
                ))
              ) : (
                <p className="py-2 text-center text-[13px] text-ink-3">
                  No spending logged this day.
                </p>
              )}
              {/* Below the spending and under its own heading, so it never
                  reads as part of the Spent figure above. */}
              {sheetDay.incomeTxns.length > 0 && (
                <>
                  <p className="pt-2 text-[12px] font-medium text-ink-3">Income</p>
                  {sheetDay.incomeTxns.map((t) => (
                    <DayEntry key={t._id} entry={t} category={getCategory(t.category)} />
                  ))}
                </>
              )}
            </div>
          </div>
        )}
      </BottomSheet>
    </motion.div>
  );
}

/**
 * The day sheet's two header figures. They are never cut or run into each
 * other (ADR 0035): they step down together to stay side by side, and once
 * 12px won't do that they stack, full size again.
 */
function DayFigures({ spent, budget }) {
  const probe = useRef(null);
  const scale = useTextScale(probe);
  const figures = [{ label: "Spent", text: formatMoney(spent) }];
  if (budget !== null) figures.push({ label: "Budget That Day", text: formatMoney(budget) });
  const labelWidth = (f) => textWidth(f.label, 12) * scale;
  return (
    <div className="rounded-md bg-surface-2 p-3.5">
      {/* What useTextScale reads. Out of flow, so it takes no room. */}
      <span ref={probe} aria-hidden="true" className="invisible absolute text-[16px]" />
      <div style={CONTAINER} className="flex flex-wrap justify-between gap-x-3 gap-y-3">
        {figures.map((f, i) => {
          const other = figures[1 - i];
          return (
            <div key={f.label} className={cn("max-w-full", i === 1 && "ml-auto text-right")}>
              <p className="text-[12px] text-ink-3">{f.label}</p>
              <p
                className="num mt-1 break-words font-medium"
                style={{
                  fontSize: other
                    ? fitPairCss(f.text, {
                        other: other.text,
                        label: labelWidth(f),
                        otherLabel: labelWidth(other),
                        max: 19,
                        gap: 12, // the row's gap-x-3
                        scale,
                      })
                    : // Alone (no budget that day), it has the whole line.
                      fitBesideCss(f.text, { max: 19, reserve: 0, scale }),
                }}
              >
                {f.text}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** One entry in the day sheet. Income is signed and green, as everywhere else. */
function DayEntry({ entry, category }) {
  return (
    <div
      style={CONTAINER}
      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg border border-hairline p-3"
    >
      <CategoryIcon category={category} />
      <div className="min-w-[5rem] flex-1" style={{ minWidth: NAME_ROOM }}>
        <p className="line-clamp-2 break-words text-[15px] font-medium tracking-[-0.01em]">
          {entry.description}
        </p>
        <p className="mt-0.5 line-clamp-2 break-words text-meta text-ink-3">{entry.category}</p>
      </div>
      <EntryAmount entry={entry} nameRoom={NAME_ROOM} />
    </div>
  );
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The selected day's figures, under the calendar. Opens the day's sheet. */
function DayStrip({ day, budgetsKnown, withYear, onOpen }) {
  const count = day.txns.length + day.incomeTxns.length;
  // Non-breaking spaces: a wrapped line never splits the count from its noun,
  // or starts with the separator.
  const entries = count === 0 ? "No\u00a0entries" : count === 1 ? "1\u00a0entry" : `${count}\u00a0entries`;
  const verdict =
    day.budget === null
      ? budgetsKnown && "No budget that day"
      : day.over
        ? `${day.restored ? "Restored · " : ""}${formatMoney(day.amount - day.budget)} over that day's ${formatMoney(day.budget)} budget`
        : `Within that day's ${formatMoney(day.budget)} budget`;
  const weekday = WEEKDAYS[new Date(`${day.ymd}T00:00:00.000Z`).getUTCDay()];
  const date = `${weekday} ${formatDay(day.ymd, { withYear })}`;
  const amount = formatMoney(day.amount);
  const probe = useRef(null);
  const scale = useTextScale(probe);

  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="day-strip"
      className="mt-3 flex min-h-[44px] w-full items-center gap-2 rounded-md border border-hairline bg-surface px-3.5 py-3 text-left transition-colors duration-base ease-out hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-surface-3"
    >
      {/* What useTextScale reads. Out of flow, so it takes no room. */}
      <span ref={probe} aria-hidden="true" className="invisible absolute text-[16px]" />
      <span className="min-w-0 flex-1">
        <span
          style={CONTAINER}
          className="flex flex-wrap items-baseline justify-between gap-x-3 text-[15px] font-semibold tracking-[-0.01em]"
        >
          <span>{date}</span>
          {/* Never broken (ADR 0035): it steps down beside the date, then
              takes its own line, full size again. */}
          <span
            className={cn("num", day.over && !day.restored && "text-negative")}
            style={{
              fontSize: fitBesideCss(amount, {
                max: 15,
                reserve: Math.ceil(textWidth(date, 15) * scale) + 12,
                scale,
              }),
            }}
          >
            {amount}
          </span>
        </span>
        <span className="num mt-1 block text-[13px] leading-snug text-ink-2">
          {verdict ? `${verdict}\u00a0· ${entries}` : entries}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
    </button>
  );
}

function PagePicker({ label, spent, index, count, onChange }) {
  const step = (delta) => onChange(Math.min(count - 1, Math.max(0, index + delta)));
  return (
    <div className="mt-4 flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={() => step(-1)}
        disabled={index === 0}
        aria-label="Previous month"
        className="flex h-11 w-11 items-center justify-center rounded-md bg-surface-2 text-ink-2 transition-colors duration-base ease-out hover:bg-surface-3 active:bg-hairline-strong disabled:opacity-30 disabled:hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft aria-hidden="true" className="h-4 w-4" />
      </button>
      <div className="text-center">
        <p className="text-[14.5px] font-semibold leading-none tracking-[-0.01em]">{label}</p>
        <p className="num mt-1 text-[12px] text-ink-3">
          {formatMoney(spent)} · {index + 1} of {count}
        </p>
      </div>
      <button
        type="button"
        onClick={() => step(1)}
        disabled={index === count - 1}
        aria-label="Next month"
        className="flex h-11 w-11 items-center justify-center rounded-md bg-surface-2 text-ink-2 transition-colors duration-base ease-out hover:bg-surface-3 active:bg-hairline-strong disabled:opacity-30 disabled:hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}

function ViewToggle({ active, onClick, icon: Icon, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex h-11 w-11 items-center justify-center rounded-[9px] transition-colors duration-base ease-out",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-surface text-ink shadow-card dark:bg-surface-3"
          : "text-ink-3 hover:text-ink-2 active:opacity-60"
      )}
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}
