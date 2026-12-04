import { Shield } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CARD_PART } from "@/components/streakCardParts";

/**
 * The foot of the streak card: restores left this period as a row of shields,
 * and the Restore button when there's a day to repair. `onRestore` is null
 * when there isn't.
 */
export default function StreakRestores({ left, total, onRestore }) {
  // Restores scale with period length, so the shield row can't be a fixed
  // three. Long periods show a count instead of an unreadable row of icons.
  const showShields = total <= 5;
  // Four or five shields and the Restore button don't both fit under 360px, so
  // there the row falls back to the count the long periods use.
  const crowded = showShields && total > 3 && Boolean(onRestore);

  return (
    <div
      data-line="restores"
      className={`${CARD_PART.restores} flex flex-wrap items-center justify-between gap-x-3 gap-y-2`}
      data-tour="streak.restores"
    >
      <div className="flex flex-wrap items-center gap-x-1.5">
        <span data-line="restores-left" className={`${CARD_PART.restoresLeft} text-ink-3`}>
          <span className="num font-semibold text-ink">{left}</span>{" "}
          {left === 1 ? "restore" : "restores"} left
        </span>
        <span
          className="flex shrink-0 items-center gap-1"
          aria-label={`${left} of ${total} restores left`}
        >
          {showShields ? (
            [...Array(total)].map((_, i) => (
              <Shield aria-hidden="true"
                key={i}
                className={cn(
                  "h-4 w-4",
                  i < left ? "fill-ink text-ink" : "text-ink-3/40",
                  // The one shield left standing is drawn full, as the long
                  // periods draw theirs.
                  crowded && (i === 0 ? "max-[359px]:fill-ink max-[359px]:text-ink" : "max-[359px]:hidden")
                )}
              />
            ))
          ) : (
            <>
              <Shield aria-hidden="true" className="h-4 w-4 fill-ink text-ink" />
              <span className="num text-[12px] font-medium text-ink-3">
                / {total}
              </span>
            </>
          )}
          {crowded && (
            <span className="num text-[12px] font-medium text-ink-3 min-[360px]:hidden">
              / {total}
            </span>
          )}
        </span>
      </div>
      {onRestore && (
        <div data-line="restore-row" className={CARD_PART.restoreRow}>
          <Button
            size="sm"
            variant="outline"
            className="h-full gap-1 px-2.5"
            data-tour="streak.restore"
            onClick={onRestore}
          >
            <Shield aria-hidden="true" className="h-3.5 w-3.5" /> Restore
          </Button>
        </div>
      )}
    </div>
  );
}
