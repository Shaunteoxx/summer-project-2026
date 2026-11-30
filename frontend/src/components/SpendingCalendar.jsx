import { cn, formatMoney } from "@/lib/utils";
import { formatDay } from "@/lib/period";

const DOW = ["S", "M", "T", "W", "T", "F", "S"];

/**
 * Calendar of daily spending across a budget period. A cell carries the date and
 * the verdict, never the amount (ADR 0014: nothing legible fits seven to a
 * phone's width). Tint mirrors the streak's verdict for the day — green when the
 * day stayed within its own daily budget, red (with a ring, so it isn't
 * color-alone) when it went over. Today is the one solid cell in the grid, and
 * days still to come are dashed outlines, since there's no verdict yet. Tapping
 * a day selects it; the caller shows its figures.
 *
 * A day that went over but was restored is green with diagonal lines over it.
 * Green because the streak came through it intact; the lines because it got
 * there by a restore, not by staying within budget. A shield in the corner was
 * tried first and was easy to miss, especially in dark mode. Lines change the
 * whole cell, which is what you see when scanning a grid, and they mean colour
 * isn't the only thing telling it apart.
 *
 * A day with income logged gets a dot in its corner. It's a marker, not an
 * amount, since income has no bearing on the day's verdict. The dot takes the
 * cell's own text colour, so it reads on every tint, including today's.
 *
 * A period is any length and may straddle a month boundary, so the grid is
 * aligned to the weekday of its first day rather than to the 1st of a month.
 *
 * Each cell is a 44px hit area whose 2px border is the space between faces
 * (clear, with the fill clipped inside it) and turns to ink when selected.
 * Seven of them need more than the card's inner width on a phone, so the grid
 * reaches into the card's padding.
 */
export default function SpendingCalendar({
  days,
  budgetsAvailable,
  selectedYmd,
  onSelectDay,
}) {
  if (days.length === 0) return null;
  const offset = new Date(`${days[0].ymd}T00:00:00.000Z`).getUTCDay();

  return (
    <div className="-mx-[18px] min-[375px]:-mx-0.5">
      <div className="grid grid-cols-7 text-center text-[12px] font-medium uppercase text-ink-3">
        {DOW.map((d, i) => (
          <span key={i} aria-hidden="true">
            {d}
          </span>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7">
        {Array.from({ length: offset }, (_, i) => (
          <span key={`pad-${i}`} />
        ))}

        {days.map((d) => {
          const spentSomething = d.amount > 0;
          const hasIncome = d.earned > 0 && !d.isFuture;
          const dateLabel = formatDay(d.ymd);
          const label = d.isFuture
            ? dateLabel
            : `${dateLabel}: spent ${formatMoney(d.amount)}${
                d.budget !== null
                  ? d.restored
                    ? ", over budget, restored"
                    : d.over
                      ? ", over budget"
                      : ", within budget"
                  : ""
              }${hasIncome ? `, income ${formatMoney(d.earned)}` : ""}`;
          const selected = d.ymd === selectedYmd && !d.isFuture;
          return (
            <button
              key={d.ymd}
              type="button"
              disabled={d.isFuture}
              onClick={() => onSelectDay(d)}
              aria-label={label}
              aria-pressed={d.isFuture ? undefined : selected}
              data-day={d.ymd}
              className={cn(
                "relative flex h-11 w-full select-none items-center justify-center rounded-[10px] border-2 border-transparent bg-clip-padding text-[14px] leading-none transition-colors duration-base ease-out",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                !d.isFuture && !d.isToday && "hover:brightness-[0.97] active:brightness-[0.93]",
                // Future days in the period are an outline, not a fill: nothing
                // has happened yet, so there's no verdict to tint.
                d.isFuture
                  ? "font-normal text-ink-3 outline-dashed outline-1 -outline-offset-[3px] outline-hairline-strong"
                  : // Today is a solid cell — the one filled shape in the grid.
                    // It keeps its verdict's colour rather than a neutral ink,
                    // because "today, and already over" is the single most
                    // useful thing this calendar can tell you.
                    d.isToday
                    ? d.over
                      ? // text-destructive-foreground, not white: on dark mode's
                        // lighter red the day number needs a near-black to stay
                        // readable (white is 3.3:1 there). White in light mode.
                        "bg-negative text-destructive-foreground"
                      : "bg-ink text-surface"
                    : d.restored
                      ? // Over, but a restore carried the streak through it.
                        "hatch-restored bg-positive/[0.09] text-positive"
                      : d.over
                        ? // The ring is deliberate: over-budget must not be
                          // signalled by colour alone.
                          "bg-negative/[0.12] text-negative ring-1 ring-inset ring-negative/40"
                        : budgetsAvailable
                          ? "bg-positive/[0.09] text-positive"
                          : spentSomething
                            ? "bg-surface-2 text-ink"
                            : "bg-surface-2 text-ink-3",
                !d.isFuture && (d.isToday ? "font-semibold" : "font-medium"),
                selected && "border-ink",
                // Today is already solid, where an ink edge alone would vanish.
                selected && d.isToday && "ring-2 ring-inset ring-surface"
              )}
            >
              {hasIncome && (
                <span
                  data-income-dot=""
                  aria-hidden="true"
                  className="absolute right-[4px] top-[4px] h-[5px] w-[5px] rounded-full bg-current"
                />
              )}
              {d.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
