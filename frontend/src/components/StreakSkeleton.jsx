import { Card, CardContent } from "@/components/ui/card";
import { HeldLine, Skeleton } from "@/components/ui/skeleton";
import { CARD_PART } from "@/components/streakCardParts";

/**
 * The streak card while it loads, in the shape of the ordinary one: the count,
 * today's bar, the week and the restores left. Most days offer no restore, so
 * no space is held for the Restore button.
 */
export default function StreakSkeleton() {
  return (
    <Card>
      <CardContent>
        <div className="flex items-center gap-3">
          <div data-line="badge" className={CARD_PART.badge}>
            <Skeleton className="h-full w-full rounded-full" />
          </div>
          <div className="flex-1">
            <HeldLine name="count" className={CARD_PART.count} bar="h-5 w-8" />
            <HeldLine name="caption" className={CARD_PART.caption} bar="h-[10px] w-24" />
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
  );
}
