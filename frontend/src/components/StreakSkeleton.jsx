import { useLayoutEffect, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { HeldLine, Skeleton } from "@/components/ui/skeleton";
import { CARD_PART } from "@/components/streakCardParts";
import { readStreakHeight } from "@/lib/streakHeight";

/**
 * The streak card while it loads. It is as tall as the card last drew at this
 * width and text size for this account (ADR 0041). With nothing remembered it
 * takes the shape of the ordinary one: the count,
 * today's bar, the week and the restores left. Most days offer no restore, so
 * no space is held for the Restore button.
 *
 * "Best · Bronze in" sits beside the count or under it, whichever fits, so words
 * of an ordinary length hold its place, unseen, and wrap where the card's do.
 */
export default function StreakSkeleton() {
  const ref = useRef(null);
  const [height, setHeight] = useState(null);
  // Before the first paint, so the ordinary shape is never seen at another size.
  useLayoutEffect(() => setHeight(readStreakHeight(ref.current)), []);
  return (
    <div ref={ref} style={height ? { height } : undefined}>
      <Card className={height ? "h-full overflow-hidden" : undefined}>
        <CardContent>
          <div className={CARD_PART.header}>
            <div className={CARD_PART.identity}>
              <div data-line="badge" className={CARD_PART.badge}>
                <Skeleton className="h-full w-full rounded-full" />
              </div>
              <div className="min-w-0">
                <HeldLine name="count" className={CARD_PART.count} bar="h-5 w-8" />
                <HeldLine name="caption" className={CARD_PART.caption} bar="h-[10px] w-24" />
              </div>
            </div>
            <div data-best className={CARD_PART.best} aria-hidden="true">
              <span className="relative">
                <span className="invisible">Best 58 · Bronze in 4</span>
                <Skeleton className="absolute inset-x-0 top-1/2 h-[10px] -translate-y-1/2" />
              </span>
            </div>
          </div>
          <div className="mt-3">
            <HeldLine name="today" className={CARD_PART.today} bar="h-[10px] w-12" />
            <div data-line="meter" className={CARD_PART.meter}>
              <Skeleton className="h-full w-full rounded-full" />
            </div>
            <HeldLine name="remaining" className={CARD_PART.remaining} bar="h-[10px] w-36" />
          </div>
          <div className="mt-3 flex justify-between gap-1.5">
            {[...Array(7)].map((_, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1">
                <div data-line="cell" className={`${CARD_PART.cell} w-full`}>
                  <Skeleton className="h-full w-full rounded-[8px]" />
                </div>
                <HeldLine name="weekday" className={CARD_PART.weekday} bar="h-2 w-2" center />
              </div>
            ))}
          </div>
          <div data-line="restores" className={CARD_PART.restores}>
            <HeldLine name="restores-left" className={CARD_PART.restoresLeft} bar="h-[10px] w-28" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
