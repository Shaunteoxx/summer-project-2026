import { Card, CardContent } from "@/components/ui/card";
import { HeldLine, Skeleton } from "@/components/ui/skeleton";

// Each part's size and place, shared by the card and the space held for it, so
// Recent doesn't move when the card draws (ticket 94).
export const CARD_PART = {
  badge: "h-[50px] w-[50px] shrink-0",
  count: "num text-[27px] leading-none",
  caption: "mt-1 text-[13px]",
  today: "mb-2 text-[13px]",
  meter: "h-1.5",
  remaining: "mt-1.5 text-[12px]",
  cell: "h-9",
  weekday: "text-overline",
  restores: "mt-3 border-t border-hairline pt-3",
  restoreRow: "h-11",
};

/**
 * The streak card while it loads, in the shape of the ordinary one: the count,
 * today's bar, the week and the restores row with its button.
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
          <div data-line="restore-row" className={`${CARD_PART.restoreRow} flex items-center`}>
            <Skeleton className="h-[10px] w-28" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
