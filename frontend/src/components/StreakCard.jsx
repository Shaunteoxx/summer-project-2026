import { useOnLedgerChange } from "@/hooks/useAddEntry";
import { useCallback, useEffect, useId, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { AlertTriangle } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import StreakBadgeSlot from "@/components/StreakBadgeSlot";
import StreakBadgesSheet from "@/components/StreakBadgesSheet";
import StreakBreakNote from "@/components/StreakBreakNote";
import StreakDayCell, { dayVerdict } from "@/components/StreakDayCell";
import StreakHeightMemory from "@/components/StreakHeightMemory";
import StreakRestoreSheet from "@/components/StreakRestoreSheet";
import RollingNumber from "@/components/RollingNumber";
import StreakPrompt from "@/components/StreakPrompt";
import StreakRestores from "@/components/StreakRestores";
import StreakSkeleton from "@/components/StreakSkeleton";
import { CARD_PART } from "@/components/streakCardParts";
import LoadFailed from "@/components/LoadFailed";
import { fetchStreak, restoreStreak } from "@/api/endpoints";
import { takeEarly } from "@/lib/earlyLoad";
import { useToast } from "@/hooks/useToast";
import { useDemoGuard } from "@/hooks/useDemoGuard";
import { haptic } from "@/lib/haptics";
import { badgeFor, nextBadge } from "@/lib/streakBadges";
import { streakMoment } from "@/lib/streakMoments";
import { cn, formatMoney, localToday } from "@/lib/utils";
import { formatDay, noWindowCopy } from "@/lib/period";
import { useBudgetPeriod } from "@/hooks/useBudgetPeriod";
import { useTour } from "@/tour/TourProvider";
import { fadeUp } from "@/animations/variants";
import { failureReason } from "@/lib/failure";

// Long enough for the card to have faded in, so the rise happens where you're
// already looking instead of during the arrival.
const MOMENT_DELAY_MS = 450;

export default function StreakCard() {
  const navigate = useNavigate();
  const weekId = useId();
  const toast = useToast();
  const guard = useDemoGuard();
  const {
    noun,
    mode: periodMode,
    loading: periodLoading,
    unknown: periodUnknown,
    pending: periodPending,
  } = useBudgetPeriod();
  // A guessed month mode would date a days period as a calendar month.
  const mode = periodUnknown ? undefined : periodMode;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [badgesOpen, setBadgesOpen] = useState(false);
  // The offer the sheet was opened with. A successful restore replaces `data`
  // while the sheet is still sliding away, and reading the live offer then
  // flashed the next offer's count (or a blank) in the closing sheet.
  const [offer, setOffer] = useState(null);
  const [restoring, setRestoring] = useState(false);
  // A rise since this device last showed the streak (see streakMoment), and
  // whether the number has rolled from the old figure to the new one yet.
  const [moment, setMoment] = useState(null);
  const [rolled, setRolled] = useState(false);

  // A failed load is kept apart from "no income": asking for income that is
  // already logged gets it logged twice.
  const [failed, setFailed] = useState(false);
  // `quiet` refreshes without the skeleton: an entry saved from the add sheet
  // over Home moves today's figures in place.
  const load = useCallback((how) => {
    const quiet = how === "quiet";
    if (!quiet) {
      setFailed(false);
      setLoading(true);
    }
    // The app started this request when it started, if it could (ticket 59).
    (takeEarly("streak") ?? fetchStreak(localToday()))
      .then((d) => {
        // Only an active streak is worth remembering or celebrating. Set only
        // when there is one: StrictMode's second fetch finds today already
        // recorded, and must not clear the first one's moment.
        if (d?.hasIncome && d.periodStatus === "active") {
          const found = streakMoment(d, localToday());
          if (found) setMoment(found);
        }
        setData(d);
      })
      .catch((err) => !quiet && setFailed(failureReason(err)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useOnLedgerChange(() => load("quiet"));

  useEffect(() => {
    if (!moment) return;
    const timer = setTimeout(() => {
      setRolled(true);
      haptic("success");
    }, MOMENT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [moment]);

  // The streak's own tour, on a visit after Home's (the provider holds it
  // until that one has run). Never over the day's celebration: a rise that
  // hasn't rolled yet is still happening.
  const live = Boolean(data?.hasIncome) && data?.periodStatus === "active";
  useTour("streak", !loading && live && (!moment || rolled));
  useTour("tip.restore", !loading && live && Boolean(data?.restore));

  const handleRestore = async () => {
    if (!offer) return;
    setRestoring(true);
    try {
      const updated = await restoreStreak({
        date: offer.date,
        today: localToday(),
      });
      setData(updated);
      // Keep tomorrow's comparison honest: the restored figure is the one
      // this device has now shown.
      streakMoment(updated, localToday());
      setConfirmOpen(false);
      toast.success("Streak restored! 🔥");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Couldn't restore streak. Please try again.");
    } finally {
      setRestoring(false);
    }
  };

  if (loading) return <StreakSkeleton />;

  if (failed) return <LoadFailed title="Couldn't Load Your Streak" reason={failed} onRetry={load} />;

  // No window running (days or term mode, lapsed or never set up): nothing to
  // budget across, so point at the settings rather than the ledger. The words
  // are the ones Home, Tracker and Plan use for the same gap (ADR 0001); only
  // the line about days in between is the card's own, and only a lapsed window
  // has any.
  if (data && data.periodStatus !== "active") {
    // The mode decides whether this names a period or a term, and it comes
    // from another request: wait for it rather than flash the wrong noun.
    if (periodLoading || periodPending) return <StreakSkeleton />;
    const copy = noWindowCopy(mode, data.periodStatus);
    return (
      <StreakHeightMemory>
        <StreakPrompt
          title={copy.title}
          action={copy.action}
          onAction={() => navigate("/more", { state: { open: "period" } })}
        >
          {copy.body}
          {data.periodStatus === "lapsed" &&
            " Days in between aren't counted for or against you."}
        </StreakPrompt>
      </StreakHeightMemory>
    );
  }

  // Needs income logged this period for a daily budget to exist.
  if (!data?.hasIncome) {
    return (
      <StreakHeightMemory>
        <StreakPrompt
          title="Start a Spending Streak"
          action="Add Income"
          onAction={() => navigate("/transactions")}
        >
          Add your income for this {noun} to unlock your daily budget and
          start a streak.
        </StreakPrompt>
      </StreakHeightMemory>
    );
  }

  const {
    today,
    currentStreak,
    longestStreak,
    savesLeftThisPeriod,
    last7,
    restore,
    breakDay,
    periodSavings,
    overspentBy = 0,
    period: activePeriod,
  } = data;
  // Past the whole period's budget: the daily figure is negative and clamped to
  // $0, which would otherwise read as a calm "nothing left" rather than a debt.
  const overspent = overspentBy > 0;
  const pct = overspent
    ? 1
    : today.budget > 0
      ? Math.min(today.spent / today.budget, 1)
      : today.spent > 0
        ? 1
        : 0;
  const daysLeft = activePeriod?.daysLeft ?? 0;

  // Yesterday's figure until the moment plays, then today's — so the number
  // visibly goes up rather than already being up when the card appears.
  const shownStreak = moment && !rolled ? moment.from : currentStreak;
  const celebrating = Boolean(moment) && rolled;
  // A record is held back with the count, or "Best" gives the roll away.
  const shownBest = (rolled ? undefined : moment?.bestFrom) ?? longestStreak;
  // The badge follows the number: yesterday's until the roll, then today's.
  const badge = badgeFor(shownStreak);
  const next = nextBadge(shownStreak);
  const upgradedTo = celebrating && moment.upgraded ? badgeFor(currentStreak) : null;

  return (
    <motion.div variants={fadeUp} initial="initial" animate="animate">
      <StreakHeightMemory>
        <Card className="overflow-hidden">
          <CardContent>
            {/* Header: current + best */}
            <div className={CARD_PART.header}>
              <div className={CARD_PART.identity} data-tour="streak.count">
                {/* The badge is the way into the whole ladder, so it's a button
                    even before the first one is earned — "what do I get at
                    five?" is the question worth answering on day one. */}
                <button
                  type="button"
                  data-line="badge"
                  onClick={() => setBadgesOpen(true)}
                  aria-label={
                    badge
                      ? `${badge.label} badge — see all streak badges`
                      : "See the streak badges"
                  }
                  className={`${CARD_PART.badge} rounded-full transition-transform duration-micro ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                >
                  <StreakBadgeSlot
                    days={shownStreak}
                    lit={celebrating}
                    burst={celebrating && (moment.upgraded || moment.newBest)}
                  />
                </button>
                <div className="min-w-0">
                  <p data-line="count" className={`${CARD_PART.count} font-medium tracking-[-0.025em]`}>
                    <RollingNumber value={shownStreak} />
                  </p>
                  <p
                    data-line="caption"
                    className={cn(CARD_PART.caption, "whitespace-nowrap", upgradedTo ? "font-medium" : "text-ink-3")}
                    style={upgradedTo ? { color: `hsl(var(--badge-${upgradedTo.key}))` } : undefined}
                  >
                    {upgradedTo
                      ? `New badge: ${upgradedTo.label}`
                      : `day${currentStreak === 1 ? "" : "s"} on budget`}
                  </p>
                </div>
              </div>
              {/* Best, and what the next five days are for. Beside the count
                  where there's room, on a line of its own where there isn't. */}
              <p data-best className={`${CARD_PART.best} text-ink-3`}>
                <span
                  className={cn(
                    "transition-colors duration-enter ease-out",
                    celebrating && moment.newBest && "font-medium text-positive"
                  )}
                >
                  {celebrating && moment.newBest ? "New best" : `Best ${shownBest}`}
                </span>
                {" · "}
                <span>
                  {next.label} in {next.daysToGo}
                </span>
              </p>
            </div>

            {/* Today's budget progress */}
            <div className="mt-3" data-tour="home.today">
              <div data-line="today" className={`${CARD_PART.today} flex flex-wrap items-baseline justify-between gap-x-3`}>
                <span className="font-medium text-ink-2">Today</span>
                <span className="num ml-auto max-w-full break-words text-right text-ink-3">
                  {overspent
                    ? formatMoney(today.spent)
                    : `${formatMoney(today.spent)} of ${formatMoney(today.budget)}`}
                </span>
              </div>
              <div data-line="meter" className={`${CARD_PART.meter} overflow-hidden rounded-full bg-surface-3`}>
                <motion.div
                  className={`h-full rounded-full ${
                    overspent || !today.within ? "bg-negative" : "bg-positive"
                  }`}
                  initial={{ width: 0 }}
                  animate={{ width: `${pct * 100}%` }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>
              <p
                data-line="remaining"
                className={`${CARD_PART.remaining} font-medium ${
                  overspent || !today.within ? "text-negative" : "text-positive"
                }`}
              >
                {overspent
                  ? `${formatMoney(overspentBy)} past this ${noun}'s budget`
                  : today.within
                    ? `${formatMoney(Math.max(today.remaining, 0))} left to spend today`
                    : `${formatMoney(Math.abs(today.remaining))} over today's budget`}
              </p>
              {overspent && (
                <div className="mt-2.5 flex items-start gap-2 rounded-md bg-negative/[0.08] p-3">
                  <AlertTriangle aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0 text-negative" />
                  <p className="text-[12px] leading-relaxed text-ink-2">
                    You&apos;ve spent more than this {noun}&apos;s income minus your{" "}
                    {formatMoney(periodSavings)} savings target, so there&apos;s no
                    daily budget left. It won&apos;t reset until{" "}
                    {activePeriod?.end ? formatDay(activePeriod.end) : "the period ends"}
                    {daysLeft > 1 ? ` — ${daysLeft} days away` : ""}. Logging new
                    income brings it back.
                  </p>
                </div>
              )}
            </div>

            {/* Last 7 days — the mini version. The full period calendar lives on
                Tracker, so the row doubles as the way there. A button's children
                are presentational to a screen reader, so the cells are hidden and
                the seven verdicts, with formatted dates, are its description. */}
            <span id={weekId} hidden>
              {last7.map(dayVerdict).join(". ")}
              {last7.length > 0 && "."}
            </span>
            <button
              type="button"
              onClick={() => navigate("/tracker")}
              data-tour="streak.week"
              aria-label="Your last 7 days — see the full period calendar"
              aria-describedby={weekId}
              className="mt-3 flex w-full justify-between gap-1.5 rounded-sm transition-opacity duration-base ease-out hover:opacity-80 active:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {last7.map((d) => (
                <StreakDayCell key={d.date} day={d} />
              ))}
            </button>

            {/* Saves + restore */}
            <StreakRestores
              left={savesLeftThisPeriod}
              total={activePeriod?.savesTotal ?? 3}
              onRestore={
                restore
                  ? () => {
                      if (guard()) return;
                      setOffer(restore);
                      setConfirmOpen(true);
                    }
                  : null
              }
            />
            <StreakBreakNote
              breakDay={breakDay}
              restore={restore}
              noun={noun}
              mode={mode}
            />
          </CardContent>
        </Card>
      </StreakHeightMemory>

      <StreakBadgesSheet
        open={badgesOpen}
        onClose={() => setBadgesOpen(false)}
        currentStreak={currentStreak}
        longestStreak={longestStreak}
      />

      {/* Restore confirmation */}
      <StreakRestoreSheet
        open={confirmOpen}
        onClose={() => !restoring && setConfirmOpen(false)}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleRestore}
        offer={offer}
        restoring={restoring}
        mode={mode}
      />
    </motion.div>
  );
}
