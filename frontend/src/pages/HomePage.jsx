import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  CalendarRange,
  ChevronRight,
  Plus,
  Receipt,
} from "lucide-react";

import PageWrapper from "@/components/PageWrapper";
import AnimatedNumber from "@/components/AnimatedNumber";
import EmptyState from "@/components/EmptyState";
import StreakCard from "@/components/StreakCard";
import CategoryIcon from "@/components/CategoryIcon";
import RepeatBadge from "@/components/RepeatBadge";
import EntryAmount from "@/components/EntryAmount";
import LoadFailed from "@/components/LoadFailed";
import { Button } from "@/components/ui/button";
import { HeldLine, Skeleton } from "@/components/ui/skeleton";
import { fetchHomeStats, fetchTransactions } from "@/api/endpoints";
import { useAuth } from "@/hooks/useAuth";
import { useBudgetPeriod } from "@/hooks/useBudgetPeriod";
import { useAddEntry, useLedgerVersion, useOnLedgerChange } from "@/hooks/useAddEntry";
import { useCategories } from "@/hooks/useCategories";
import { formatMoney, localToday } from "@/lib/utils";
import {
  emptyThisPeriodLine,
  formatDay,
  formatDayRange,
  formatMonthName,
  noWindowCopy,
  recentRange,
} from "@/lib/period";
import { SETUP } from "@/lib/setup";
import { SetupCard, useSetupQuest } from "@/tour/SetupQuest";
import { useTour } from "@/tour/TourProvider";
import { fadeUp } from "@/animations/variants";
import { failureReason } from "@/lib/failure";
import { takeEarly } from "@/lib/earlyLoad";
import { greetingName } from "@/lib/displayName";
import { useTextScale } from "@/hooks/useTextScale";
import { CONTAINER, fitBesideCss, fitScaledCss, stepBy } from "@/lib/fit";
import { usePaceLayout } from "@/hooks/usePaceLayout";

// A line's size and place, shared with the space held for it while loading, so
// nothing moves when the figures land (ticket 94). Colour and alignment aren't
// part of it.
const LINE = {
  greeting: "text-title",
  date: "mt-1 text-[13px]",
  overline: "text-overline",
  figure: "num-display mt-2 text-display",
  // 16px at the normal size, in ems of the 12px label so the line grows with
  // it and the label never runs into the bar (ticket 120).
  spent: "h-[calc(4em/3)] text-[12px]",
  bar: "mt-1 h-1",
  elapsed: "mt-1.5 h-[calc(4em/3)] text-[12px]",
  window: "mt-3 text-[12px]",
  strip: "num mt-1 text-[17px] font-medium",
};

/** How many recent entries the home list shows. */
const RECENT_COUNT = 4;

export default function HomePage() {
  const navigate = useNavigate();
  const { openAdd } = useAddEntry();
  // Rises when the add sheet over this page saves an entry (ADR 0045 item 3).
  const ledgerVersion = useLedgerVersion();
  const { user } = useAuth();
  const period = useBudgetPeriod();
  const { getCategory } = useCategories();
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState([]);
  // Whether anything has ever been spent — the setup's last step. The list
  // below only keeps four, so it's read off the full fetch here.
  const [hasExpense, setHasExpense] = useState(false);
  const [statsLoading, setStatsLoading] = useState(true);
  const [listLoading, setListLoading] = useState(true);
  // The page's words depend on the budget mode, so it waits to know it. A
  // failed period request ends the wait: the figures still show, in words
  // that fit any mode.
  // A failed period asks for no list (ADR 0011), so there is none to wait on.
  const loading =
    statsLoading || (listLoading && !period.failed) || Boolean(period.pending);

  // The stats request failed. Every figure and the new-user flag come from it,
  // so without them the page could only show zeros, which says "you have no
  // money" to someone who is simply offline.
  const [statsFailed, setStatsFailed] = useState(false);
  // `quiet` refreshes the figures in place, with no skeleton: an entry saved
  // from the sheet over this page. A quiet failure keeps the figures shown.
  const loadStats = (how) => {
    const quiet = how === "quiet";
    if (!quiet) {
      setStatsFailed(false);
      setStatsLoading(true);
    }
    // The app started this request when it started, if it could (ticket 59).
    (takeEarly("homeStats") ?? fetchHomeStats(localToday()))
      .then(setStats)
      .catch((err) => {
        if (quiet) return;
        setStats(null);
        setStatsFailed(failureReason(err));
      })
      .finally(() => setStatsLoading(false));
  };
  useEffect(() => {
    loadStats();
  }, []);
  useOnLedgerChange(() => loadStats("quiet"));

  // Recent entries come from the window the user is budgeting in, not from the
  // calendar month. Asking the list endpoint for no range means "this calendar
  // month", which on the 1st is wrong for a days period that began last month.
  // Term mode is the exception (ADR 0002): a term is one sum spread over its
  // months, so the list reaches back to the term's start, and a new cycle
  // still shows the entries before it.
  // Its two days, not the object, so the request below reruns only when they
  // change.
  const recentWindow = recentRange(period);
  const listStart = recentWindow?.start;
  const listEnd = recentWindow?.end;
  useEffect(() => {
    // A failed period leaves no window to ask about (ADR 0011). Back to
    // waiting, so a retry that works doesn't flash an empty list before its
    // rows arrive.
    if (period.loading || period.failed) {
      setListLoading(true);
      return undefined;
    }
    // Only the latest ask may fill the list: the window can change while a
    // slower answer for the old one is still on its way.
    let superseded = false;
    // The list endpoint sorts newest-first and takes no limit, so slice
    // client-side. A failure here costs the Recent block, not the page.
    const range = listStart ? { start: listStart, end: listEnd } : undefined;
    // The page may have asked already (ADR 0041).
    (takeEarly("transactions", { range, pending: period.pending }) ?? fetchTransactions(range))
      .catch(() => [])
      .then((txns) => {
        // While the period is still on its way this answer is for no range,
        // the calendar month, which must never reach the screen (ADR 0011).
        if (superseded || period.pending) return;
        const list = Array.isArray(txns) ? txns : [];
        setRecent(list.slice(0, RECENT_COUNT));
        setHasExpense(list.some((t) => t.type === "expense"));
        setListLoading(false);
      });
    return () => {
      superseded = true;
    };
  }, [period.loading, period.failed, period.pending, listStart, listEnd, ledgerVersion]);

  // The server resolves which period is active; a null one means days mode
  // with nothing running, and the hero becomes a prompt to start the next.
  const activePeriod = stats?.period ?? period.current;
  const noPeriod = !activePeriod;
  // A new user has never logged an entry, in any period (GLOSSARY.md, ADR
  // 0002). Every figure on this page derives from the ledger, so for them it
  // would all read zero — which says "you have no money", not "you haven't told
  // me anything yet" — and the page becomes the welcome and the setup instead.
  //
  // The server says which it is. Guessing from this period's figures or list
  // greeted anyone with months of history as new on the first day of every
  // period. Until the stats arrive, or if they fail, nobody is new: the welcome
  // and its tour are for someone known to be.
  const newUser = !loading && stats?.newUser === true;
  // Only the greeting word has a second source. While the stats have failed,
  // the account's own flag (/api/auth/me) tells a brand-new user from a
  // returning one; it's read once per app load, so once stats load they win.
  // The welcome tour and onboarding still wait for the stats to say so.
  // ADR 0015: by display name when there is one, else by username.
  const greetName = stats ? greetingName(stats) : statsFailed ? greetingName(user) : undefined;
  const greetAsNew = !loading && (statsFailed ? user?.newUser === true : newUser);
  // A returning user whose period has no entries yet. They get the whole page,
  // and Recent says the period is empty rather than looking broken — unless
  // it has the term's earlier entries to list.
  const showEmptyLine =
    !loading && stats?.emptyThisPeriod === true && !(period.term && recent.length > 0);
  const daysLeft = activePeriod?.daysLeft ?? 0;
  const noun = period.noun;
  // A month, and a term's monthly cycle, are named; a days period, or an
  // unknown one, is "this period".
  const windowName =
    noun === "month" && activePeriod?.start
      ? formatMonthName(activePeriod.start)
      : `this ${noun}`;
  // Month mode's window is the calendar, so there is always one. The other two
  // are started by hand, and until one is there's nothing for a daily budget to
  // divide — which makes starting it the genuine first step, not an optional
  // extra mentioned on another screen.
  const needsPeriod = noPeriod && period.mode !== "month";
  // What setting this account up actually involves, in order. The steps differ
  // by mode rather than by wording: a term is a span you declare once and then
  // fund with a single lump sum, a days period is a span you re-start each time
  // one ends, and a month needs no span at all. Each step opens the thing it
  // describes rather than naming a row to go and find — see lib/setup.
  const setup = SETUP[period.mode] ?? SETUP.month;
  // Which of those steps are done, and the guide that walks through the rest.
  const quest = useSetupQuest({
    mode: period.mode,
    hasWindow: Boolean(period.current),
    needsPeriod,
    stats,
    hasExpense,
    newUser,
    // The steps differ by mode, so they wait for it to be known.
    loading: loading || Boolean(period.unknown),
  });
  // One failure, one message: it's placed once per layout below.
  const periodRetryBlock = period.failed && !loading && (
    <LoadFailed
      title="Couldn't Load Your Budget Period"
      reason={period.failed}
      onRetry={period.refresh}
    />
  );
  // Title, sentence and button for the missing window come from lib/period so
  // Tracker and Plan say the same thing about the same gap. Only the checklist
  // below is Home's own.
  const noWindow = noWindowCopy(period.mode, period.status);
  const overspent = (stats?.leftToSpend ?? 0) < 0;

  // First visit to a brand-new account: the welcome, which starts the guided
  // setup. Once everything in it is done: the card that closes it. Otherwise,
  // once there's something on this page to explain: its tour — but not while
  // setup is still under way, which has its own guide.
  useTour(
    "setup.welcome",
    !loading && !period.loading && !period.unknown && newUser && !quest.begun
  );
  useTour(
    "setup.finish",
    !loading && !newUser && quest.begun && quest.allDone && !quest.answered
  );
  useTour(
    "home",
    !loading && !statsFailed && !period.unknown && !newUser && !noPeriod && !quest.visible
  );
  useTour("tip.overspent", !loading && !newUser && overspent);

  // The pace bar. Fill is how much of the period's budget has gone; the tick is
  // where you'd be if you spent evenly. Fill past the tick is the trouble case
  // and short of it is fine — both numbers already exist, they were just never
  // compared.
  // In term mode the window's money is its slice of the lump sum, which
  // arrived in an earlier cycle — periodIncome is 0 from cycle two on, and
  // dividing by it would peg the bar over pace forever.
  const periodBudget = stats?.periodFunding ?? stats?.periodIncome ?? 0;
  const budget = Math.max(periodBudget - (stats?.periodSavings ?? 0), 0);
  const spent = stats?.periodExpenses ?? 0;
  const spentPct = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
  const totalDays = activePeriod?.days ?? 0;
  const elapsedPct =
    totalDays > 0 ? Math.min(((totalDays - daysLeft) / totalDays) * 100, 100) : 0;
  const fillPct = overspent ? 100 : spentPct;
  // How far off even spending you are, in money.
  //
  // This read "Ahead of pace" / "Behind pace", and inverted against the bar
  // directly below it: on the bar, fill past the tick is the trouble case — so
  // "ahead" meant bad there and good in the label, twenty pixels apart. Under
  // and over can't swap like that, because they describe an amount rather than
  // a position in a race.
  //
  // A number rather than a verdict for the same reason the rest of the hero is
  // figures: the two percentages either side of the bar already say which way
  // this is going, and the one thing they can't say is by how much — a
  // percentage of a budget isn't a sum you can spend.
  const paceGap = budget * (elapsedPct / 100) - spent;
  // Under half a dollar either way is not a gap worth naming, and "$0.00 under
  // pace" would be a worse sentence than the one it replaced.
  const onPace = Math.abs(paceGap) < 0.5;
  const paceVerdict = overspent
    ? `${formatMoney(Math.abs(stats?.leftToSpend ?? 0))} past`
    : onPace
      ? "On even pace"
      : `${formatMoney(Math.abs(paceGap))} ${paceGap > 0 ? "under" : "over"} pace`;
  // With no budget and no period there is no even pace to be off.
  const showVerdict = !loading && (overspent || (totalDays > 0 && budget > 0));

  // Which window all of the above is about, for the two modes the date line
  // can't say it for: a calendar month is already named there.
  //
  // Named the way the Budget Period sheet names them, so what you chose there
  // is what you read here. Days mode gets its length, which is the point of it.
  const windowLine = (() => {
    if (!activePeriod?.start) return null;
    // Two-digit years here only. A term crossing a new year is the one case
    // that spends four characters on each, and at 320px that is exactly what
    // pushes this line onto a second row — measured, not guessed. Everywhere
    // else the year stays in full; "Runs to 31 Dec 26" reads worse in the
    // setup form, which has the width for it.
    const range = formatDayRange(activePeriod, { shortYear: true });
    const mode = stats?.mode ?? period.mode;
    if (mode === "term") {
      const cycle = activePeriod.cycles
        ? ` · Month ${activePeriod.cycle} of ${activePeriod.cycles}`
        : "";
      // The whole term's span, not this cycle's. The cycle's dates are already
      // implied twice over — the overline says "this month" and the cycle
      // counter says which one — while the term's are on no other part of this
      // screen. Falls back to the cycle if the term hasn't loaded.
      const span = period.term
        ? formatDayRange(period.term, { shortYear: true })
        : range;
      return `Allowance · ${span}${cycle}`;
    }
    if (mode === "days") return `${activePeriod.days}-Day Period · ${range}`;
    return null;
  })();

  const { paceRef, verdictRef, verdictWidth, spentText, verdictCrowded, elapsedText, elapsedWide } =
    usePaceLayout({ loading, showVerdict, paceVerdict, fillPct, elapsedPct, noun });

  const verdictButton = (placement) => (
    /* The one interpretation on the hero, so it links to where the
       interpretation is worked out rather than trying to explain itself in
       three words. On the bar's label line it is 44px tall, centred on that
       line without making it taller: it overhangs only things that can't be
       tapped, the hero figure above and the bar below. */
    <button
      ref={verdictRef}
      type="button"
      data-tour="home.verdict"
      onClick={() => navigate("/plan", { state: { focus: "pace" } })}
      aria-label={`${paceVerdict} — see your pace and forecast`}
      className={`${placement} flex min-w-[44px] items-center justify-end gap-0.5 rounded-sm text-[12px] font-medium transition-colors duration-base ease-out active:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        overspent
          ? "text-negative"
          : onPace
            ? "text-ink-2"
            : paceGap > 0
              ? "text-positive"
              : "text-warning"
      }`}
    >
      {paceVerdict}
      <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
    </button>
  );

  return (
    <PageWrapper>
      {/* Greeting — left, with the full date. The hero below is centred; these
          are two zones on purpose, not one broken column. */}
      <motion.div variants={fadeUp} initial="initial" animate="animate">
        {loading ? (
          <HeldLine name="greeting" className={LINE.greeting} bar="h-[17px] w-[56%]" />
        ) : (
          // A username is one unbroken word, up to 20 characters, and a display
          // name can be 20 wide characters with no spaces. Left whole, a wide
          // one widens the page, and a phone then lays the fixed dock out to
          // that width, with the + off the screen.
          <h1 data-line="greeting" className={`break-words ${LINE.greeting}`}>
            {/* "Welcome back" is wrong for someone who has never logged
                anything — there is no back to come to yet. An empty period
                is not that: they have been here before. */}
            {greetAsNew ? "Welcome" : "Welcome back"}
            {greetName ? `, ${greetName}` : ""}
          </h1>
        )}
        {loading ? (
          <HeldLine name="date" className={LINE.date} bar="h-[11px] w-[42%]" />
        ) : (
          <p data-line="date" className={`${LINE.date} text-ink-3`}>
            {formatDay(localToday())}
            {activePeriod && !newUser
              ? ` · ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left in ${windowName}`
              : ""}
          </p>
        )}
      </motion.div>

      {/* A new user: nothing logged, ever. The hero, the strip, the streak and
          the totals would all read zero, which says "you have no money" rather
          than "you haven't told me anything yet" — so none of them render.
          What's left is the gap, named, and the steps that close it.

          Which gap, though, depends on the mode. Month mode always has a window
          — the calendar supplies one — so the first thing to do really is log
          some money. Days and term mode don't: you start a window yourself, and
          until you have, logging income buys you nothing, because there is no
          span for a daily budget to divide. This block used to ignore that and
          tell every newcomer to "log the money coming in this period" over a
          period that didn't exist, with the one mandatory step missing.

          So the action offered is whichever step is actually first, and the
          card below lists all of them in order. */}
      {newUser && periodRetryBlock}
      {newUser && !period.unknown && (
        <motion.div variants={fadeUp} initial="initial" animate="animate">
          {needsPeriod ? (
            <EmptyState
              icon={CalendarRange}
              title={noWindow.title}
              body={noWindow.body}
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
              title="Nothing Logged Yet"
              body={setup.logBody}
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
          )}

          <div className="mt-[34px]">
            <SetupCard
              quest={quest}
              newUser
              alternatives={setup.alternatives}
              onChangeMode={() => navigate("/more", { state: { open: "period" } })}
            />
          </div>
        </motion.div>
      )}

      {statsFailed && !loading && (
        <LoadFailed title="Couldn't Load Your Stats" reason={statsFailed} onRetry={loadStats} />
      )}

      {!newUser && !statsFailed && (
        <>

      {/* Hero */}
      <motion.div
        variants={fadeUp}
        initial="initial"
        animate="animate"
        className="mt-[25px]"
      >
        {!loading && noPeriod && period.unknown ? (
          // No window from the stats and no mode to explain why: which gap
          // this is isn't known, so it isn't named.
          periodRetryBlock
        ) : !loading && noPeriod ? (
          /* The same shape as the other two empty states on this page, rather
             than a sentence with a full-width button under it. A page-wide
             button reads as the primary action of a form; this is a gap being
             named, and the thing that closes it is one option, not a submit. */
          <EmptyState
            icon={CalendarRange}
            title={
              period.status === "lapsed"
                ? "Your Last Budget Period Has Ended"
                : "No Budget Period Running Yet"
            }
            body={
              period.status === "lapsed"
                ? "Days since it ended aren't budgeted or counted towards your streak. Start the next one to pick up where you left off."
                : "Set one up and you'll get a daily budget from whatever's left after savings."
            }
            action={
              <Button
                className="mt-[22px] w-auto px-5"
                onClick={() => navigate("/more", { state: { open: "period" } })}
              >
                {period.status === "lapsed" ? "Start Next Period" : "Set Up a Period"}
              </Button>
            }
          />
        ) : (
          <>
            <div
              className="flex flex-col items-center text-center"
              style={CONTAINER}
              data-tour={loading ? undefined : "home.hero"}
            >
              {/* Even the overline waits. It names a figure, and a label over a
                  blank is a claim the screen can't back up yet. */}
              {loading ? (
                // The room the loaded overline takes, unseen, so it wraps where
                // that one does (ticket 123). The words come from an attribute
                // through CSS, so nothing reads them and none can be found.
                <div
                  data-line="overline"
                  className={`${LINE.overline} relative`}
                  aria-hidden="true"
                >
                  <span
                    data-hold={`Left to Spend This ${noun === "period" ? "Period" : "Month"}`}
                    className="invisible block before:content-[attr(data-hold)]"
                  />
                  <Skeleton className="absolute inset-x-0 top-1/2 mx-auto h-[9px] w-[82px] -translate-y-1/2" />
                </div>
              ) : (
                <p data-line="overline" className={`${LINE.overline} text-ink-3`}>
                  {overspent
                    ? "Over Budget"
                    : `Left to Spend This ${noun === "period" ? "Period" : "Month"}`}
                </p>
              )}
              <HeroFigure
                loading={loading}
                amount={stats?.leftToSpend}
                overspent={overspent}
              />
            </div>

            {/* Pace bar. Each label rides the thing it names — the spent
                figure sits over the middle of the fill, the elapsed figure over
                the tick — so both move as the month does and neither has to be
                matched to its mark by guesswork.

                The verdict shares the top line with the spent figure: it is
                that figure's reading, and a row of its own put it three lines
                below the number it was interpreting. A moving label and a
                pinned one on one line would eventually collide, so the spent
                label's clamp is told how much of the right-hand end the
                verdict is occupying and stops before it. */}
            <div ref={paceRef} className="mt-[18px]" data-tour={loading ? undefined : "home.pace"}>
              {loading ? (
                <div data-line="spent" className={LINE.spent} />
              ) : (
                <div data-line="spent" className={`relative ${LINE.spent}`}>
                  <TrackingLabel
                    pct={fillPct / 2}
                    rightInset={verdictWidth && !verdictCrowded ? verdictWidth + 8 : 0}
                    className={`text-[12px] font-medium leading-4 ${
                      overspent ? "text-negative" : "text-ink-2"
                    }`}
                  >
                    {spentText}
                  </TrackingLabel>

                  {showVerdict && !verdictCrowded && verdictButton("absolute right-0 top-1/2 h-11 -translate-y-1/2")}
                </div>
              )}
              {!loading && showVerdict && verdictCrowded && (
                <div className="flex justify-end">{verdictButton("min-h-11 max-w-full text-right")}</div>
              )}

              {/* An empty track with no fill and no tick is a bar claiming
                  you've spent nothing, so while loading it's a skeleton at the
                  bar's own height rather than the bar itself. */}
              {loading ? (
                <div data-line="bar" className={LINE.bar}>
                  <Skeleton className="h-full w-full rounded-full" />
                </div>
              ) : (
                <div
                  data-line="bar"
                  className={`relative ${LINE.bar} rounded-full bg-surface-3`}
                  role="img"
                  aria-label={
                    totalDays > 0 && budget > 0
                      ? `${Math.round(fillPct)}% of your budget spent, ${Math.round(elapsedPct)}% of the ${noun} passed — ${paceVerdict}`
                      : `${formatMoney(spent)} of ${formatMoney(budget)} used`
                  }
                >
                  <div
                    className={`h-full rounded-full ${
                      overspent ? "bg-negative" : "bg-ink"
                    }`}
                    style={{ width: `${fillPct}%` }}
                  />
                  {totalDays > 0 && (
                    <span
                      className="absolute -top-1 h-3 w-[1.5px] rounded-full bg-ink-3"
                      style={{ left: `${elapsedPct}%` }}
                      aria-hidden="true"
                    />
                  )}
                </div>
              )}

              {loading ? (
                <div data-line="elapsed" className={`${LINE.elapsed} flex items-center justify-between`}>
                  <Skeleton className="h-[10px] w-[44%]" />
                  <Skeleton className="h-[10px] w-[26%]" />
                </div>
              ) : (
                totalDays > 0 && (
                  elapsedWide ? (
                    <p data-pace-label data-line="elapsed" className="mt-1.5 text-center text-[12px] leading-4 text-ink-3">
                      {elapsedText}
                    </p>
                  ) : (
                    <div data-line="elapsed" className={`relative ${LINE.elapsed}`}>
                      <TrackingLabel pct={elapsedPct} className="text-[12px] leading-4 text-ink-3">
                        {elapsedText}
                      </TrackingLabel>
                    </div>
                  )
                )
              )}
            </div>

            {/* Sits under the figures rather than above them: the hero states
                the amount, this qualifies it. In term mode it also carries the
                cycle, which is the only place on Home the whole allowance's
                shape shows. */}
            {/* Known before the figures are, from the period: month mode has
                none, and holds nothing. */}
            {windowLine &&
              (loading ? (
                <HeldLine name="window" className={LINE.window} bar="h-[10px] w-[58%]" center />
              ) : (
                <p data-line="window" className={`${LINE.window} text-center text-ink-3`}>
                  {windowLine}
                </p>
              ))}

            {overspent && (
              <div
                className="mt-[18px] rounded-md bg-negative/[0.08] p-3.5"
                data-tour="home.overspent"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-negative" />
                  <p className="text-[12.5px] leading-relaxed text-ink-2">
                    You&apos;re{" "}
                    <b className="font-semibold text-negative">
                      {formatMoney(Math.abs(stats.leftToSpend))}
                    </b>{" "}
                    past this {noun}&apos;s budget. There&apos;s no daily budget
                    until that gap closes.
                  </p>
                </div>
                {/* The sentence used to name both remedies and link to neither,
                    which left the one screen that most needs a next step as a
                    dead end. The buttons carry them now, so the prose no longer
                    repeats them.

                    Outline, not ghost: a recovery path shouldn't outshout the
                    figure above it, but ghost on this tinted panel has neither
                    border nor fill, so it read as bold text rather than as
                    something you can tap. The border is the smallest thing that
                    says "control" without competing with the hero. */}
                <div className="mt-3 flex flex-wrap gap-2 pl-[26px]">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-11 w-auto px-3"
                    onClick={() => openAdd("income")}
                  >
                    Add Income
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-11 w-auto px-3"
                    onClick={() =>
                      navigate("/more", { state: { open: "savings" } })
                    }
                  >
                    Lower Target
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </motion.div>

      {/* In / Out / Reserved — a hairline strip, not three more cards.
          In term mode the first cell is the month's share of the allowance
          rather than income logged, which from month two on is nothing: "In
          $0.00" under a hero reading "$1,055.00 left to spend" leaves the
          headline figure with no visible source. Named for what it is, the
          three cells subtract to the hero exactly. */}
      {!noPeriod && (
        // The period's money in one line — and the way into the page that
        // breaks it down. Home is a glance; these three figures (they subtract
        // to the hero above) are exactly what Tracker's donut and calendar
        // expand, so the strip doubles as the door to them rather than making
        // the reader hunt for the right tab. The values stay readable to a
        // screen reader; an sr-only line names the action the chevron implies.
        <button
          type="button"
          onClick={() => navigate("/tracker")}
          data-tour={loading ? undefined : "home.strip"}
          className="group mt-[10px] flex w-full items-stretch border-y border-hairline text-center transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {/* Thirds, until a figure is too wide for its third: then the cells
              wrap rather than run together or push the page sideways. Each
              cell rules its own left edge, and the one starting a row has
              its rule clipped off. */}
          <span className="min-w-0 flex-1 overflow-hidden" style={CONTAINER}>
            <span className="-ml-px flex flex-wrap">
              <StripCell
                label={stats?.periodFunding == null ? "In" : "Allowance"}
                value={stats?.periodFunding ?? stats?.periodIncome}
                loading={loading}
                accent
              />
              <StripCell label="Out" value={stats?.periodExpenses} loading={loading} />
              <StripCell label="Reserved" value={stats?.periodSavings} loading={loading} />
            </span>
          </span>
          <span
            className="flex shrink-0 items-center pl-1 pr-0.5 text-ink-3"
            aria-hidden="true"
          >
            <ChevronRight aria-hidden="true" className="h-4 w-4 transition-transform duration-base ease-out group-hover:translate-x-0.5" />
          </span>
          <span className="sr-only">See the full breakdown on Tracker</span>
        </button>
      )}

      {/* Where the setup checklist and Recent would have said more. With no
          figures the hero above has already said it. */}
      {!noPeriod && periodRetryBlock}

      {/* Setup, still under way. Below the figures rather than above them:
          the hero is what the last step just changed, and the reason to look
          at this page at all. */}
      {quest.visible && (
        <div className="mt-4">
          <SetupCard quest={quest} newUser={false} />
        </div>
      )}

      {/* Today's budget + streak. Not while there's no period: the card's own
          empty state says "No budget period running" with a button to start
          one, which is what the hero above is already saying — two prompts for
          the same missing thing, three lines apart, each with its own button.
          The totals and Recent below stay, because those are true with or
          without a period. */}
      {!noPeriod && (
        <div className="mt-4">
          <StreakCard />
        </div>
      )}

      {/* Totals */}
      {/* Recent — replaces the old Quick actions block, three of whose four
          links went to tabs already one tap away. "What did I just spend" is
          the actual reason people open a manual tracker. */}
      {!period.failed && (
        <section className="mt-4">
          {/* The heading is the link, and it sits on the left.
            
              The add button is fixed to the bottom-right of this same column, so
              anything interactive at the right edge can end up underneath it —
              measured: a real tap at the old "See All"'s centre opened the add
              sheet instead of the ledger, and no amount of bottom padding moves a
              mid-page header out from under a fixed button. Keeping the only
              control on the left puts it permanently out of that lane.

              Folding the link into the heading also makes it one 44px-tall target
              instead of a 19px one, and drops a second tap target that said the
              same thing the heading already implied. */}
          <h2 className="mb-2.5">
            <button
              type="button"
              onClick={() => navigate("/transactions")}
              aria-label="Recent entries — see all"
              className="-my-2 flex min-h-[44px] items-center gap-1 rounded-sm py-2 text-left transition-colors duration-base ease-out hover:text-ink-2 active:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="text-overline text-ink-3">Recent</span>
              <ChevronRight className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
            </button>
          </h2>

          {loading ? (
            <div className="-mx-4 border-y border-hairline bg-surface">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 px-4 py-3.5 [&+&]:border-t [&+&]:border-hairline"
                >
                  <Skeleton className="h-[34px] w-[34px] rounded-sm" />
                  <div className="flex-1">
                    <Skeleton className="h-[11px] w-1/2" />
                    <Skeleton className="mt-2 h-[9px] w-2/3" />
                  </div>
                  <Skeleton className="h-3 w-14" />
                </div>
              ))}
            </div>
          ) : (
            <ul className="-mx-4 border-y border-hairline bg-surface">
              {/* A returning user's empty period, said in one line rather than
                  an empty list — and not the new user's "Nothing Logged Yet",
                  which this isn't (ADR 0002). */}
              {showEmptyLine && (
                <li className="border-t border-hairline px-4 py-3.5 text-[13px] text-ink-3 first:border-t-0">
                  {emptyThisPeriodLine(stats?.mode ?? period.mode)}
                </li>
              )}
              {recent.map((t) => {
                const category = getCategory(t.category);
                return (
                  <li key={t._id ?? t.id} className="border-t border-hairline first:border-t-0">
                    <button
                      onClick={() => navigate("/transactions")}
                      style={CONTAINER}
                      className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-3.5 text-left transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <CategoryIcon category={category} />
                      {/* Room for the text comes first: past this floor the amount
                          moves to its own line (ADR 0035) instead of squeezing
                          the date and category away. */}
                      <span className="min-w-[5rem] flex-1" style={{ minWidth: "max(5rem, 5em)" }}>
                        <span className="flex items-center gap-1.5 text-[15px] font-medium tracking-tight">
                          <span className="min-w-0 line-clamp-2 break-words [&:has(+*)]:min-w-[7ch]">{t.description || t.category}</span>
                          <RepeatBadge transaction={t} />
                        </span>
                        <span className="mt-0.5 line-clamp-2 break-words text-[12.5px] text-ink-3">
                          {formatDay(t.date)} · {t.category}
                        </span>
                      </span>
                      <EntryAmount entry={t} nameRoom="max(5rem, 5em)" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
        </>
      )}
    </PageWrapper>
  );
}

/**
 * The hero figure never wraps (ADR 0022). Past about a million it steps down
 * a size, and past what its line holds at that size (a 320px screen, or 200%
 * text) it shrinks to fit, down to ADR 0035's 12px.
 */
function heroFontSize(amount, scale) {
  const text = formatMoney(amount ?? 0);
  return fitScaledCss(text, { max: stepBy(text, [[14, 28], [11, 34]], 46), scale });
}

// The hero's line at its full size: text-display's 46px at 1.04.
const HERO_LINE = 47.84;

/** The hero's figure, and the space held for it while loading. */
function HeroFigure({ loading, amount, overspent }) {
  const probe = useRef(null);
  const scale = useTextScale(probe);
  const style = {
    fontSize: heroFontSize(loading ? 0 : amount, scale),
    // The figure's size follows its length, which isn't known while loading:
    // the line keeps its full height at every text size, so nothing moves
    // (tickets 94, 124; ADR 0041).
    minHeight: `${(HERO_LINE * scale).toFixed(2)}px`,
  };
  return (
    <>
      {loading ? (
        <HeldLine name="figure" className={LINE.figure} bar="h-10 w-[172px] rounded-md" style={style} />
      ) : (
        <p
          data-line="figure"
          className={`${LINE.figure} max-w-full whitespace-nowrap ${
            overspent ? "text-negative" : "text-ink"
          }`}
          style={style}
        >
          <AnimatedNumber
            value={Math.abs(amount ?? 0)}
            prefix={overspent ? "−$" : "$"}
            decimals={2}
            // Remembered across visits: after logging a coffee, this is the
            // figure that ticks down by exactly that much.
            memoryKey="home.leftToSpend"
          />
        </p>
      )}
      {/* What useTextScale reads. Out of flow, so it takes no room. */}
      <span ref={probe} aria-hidden="true" className="invisible absolute text-[16px]" />
    </>
  );
}

/**
 * A caption centred on a moving point of the bar.
 *
 * Centring alone would push the label off the card whenever its point nears
 * either end — and the elapsed marker crosses both ends every period, so this
 * is the normal case, not an edge one. Clamping needs the label's own width,
 * which only the browser knows, so it's measured after layout and fed into a
 * CSS clamp(). The label tracks its point exactly until it would overflow, then
 * rests against the edge.
 *
 * `rightInset` reserves space at that right-hand edge for something already
 * parked there — the pace verdict — so the label comes to rest beside it
 * rather than on top of it.
 */
function TrackingLabel({ pct, rightInset = 0, className = "", children }) {
  const ref = useRef(null);
  const [half, setHalf] = useState(0);

  // Measured again whenever the label's own box changes, so a bigger text size
  // moves the clamp with it.
  useLayoutEffect(() => {
    const label = ref.current;
    if (!label) return undefined;
    const read = () => setHalf(label.offsetWidth / 2);
    read();
    if (typeof ResizeObserver !== "function") return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(label);
    return () => watch.disconnect();
  }, [children]);

  return (
    <span
      ref={ref}
      data-pace-label
      className={`absolute top-0 -translate-x-1/2 whitespace-nowrap ${className}`}
      style={{
        left: `clamp(${half}px, ${pct}%, calc(100% - ${half + rightInset}px))`,
      }}
    >
      {children}
    </span>
  );
}

/**
 * One figure of Home's strip. It is never broken (ADR 0035): one too wide even
 * for a line of the strip to itself steps down to fit it, at whatever size the
 * text is drawn. Sized from the final amount, so a count-up doesn't resize it.
 */
function StripCell({ label, value, loading, accent }) {
  const probe = useRef(null);
  const scale = useTextScale(probe);
  return (
    <span className="relative block max-w-full flex-1 px-1.5 py-2 before:absolute before:inset-y-3 before:left-0 before:w-px before:bg-hairline">
      {/* What useTextScale reads. Out of flow, so it takes no room. */}
      <span ref={probe} aria-hidden="true" className="invisible absolute text-[16px]" />
      <span className="block text-overline uppercase text-ink-3">{label}</span>
      {loading ? (
        <HeldLine as="span" name="strip" className={LINE.strip} bar="h-3.5 w-16" center />
      ) : (
        <span
          data-line="strip"
          className={`${LINE.strip} block break-words ${
            accent ? "text-positive" : "text-ink"
          }`}
          // reserve: the cell's px-1.5.
          style={{ fontSize: fitBesideCss(formatMoney(value ?? 0), { max: 17, reserve: 12, scale }) }}
        >
          <AnimatedNumber
            value={value ?? 0}
            prefix="$"
            decimals={2}
            memoryKey={`home.strip.${label}`}
          />
        </span>
      )}
    </span>
  );
}
