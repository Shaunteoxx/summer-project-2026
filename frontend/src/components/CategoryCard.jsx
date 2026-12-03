import DonutChart from "@/components/DonutChart";
import AnimatedNumber from "@/components/AnimatedNumber";
import { Card, CardContent } from "@/components/ui/card";
import { formatMoney } from "@/lib/utils";
import { fitSize } from "@/lib/fit";

/**
 * Spending by Category — a 112px ring beside a right-aligned value list.
 *
 * Arcs are contiguous (no padding angle, butt caps): the eight category hues
 * are perceptually matched, so they separate on colour alone and a gap between
 * them just makes a small donut look chewed.
 *
 * Props only, for the design harness, as SavedVsSpentCard is.
 */
export default function CategoryCard({ byCategory, spent, emptyNoun }) {
  // The total in the ring steps down to 12px and then leaves the ring for its
  // own line under the card's row (ADR 0035); the ring keeps its "Spent".
  const spentText = formatMoney(spent);
  const spentSize = fitSize(spentText, 80, 18);
  return (
    <Card>
      <CardContent className="px-[18px] py-5">
        <h2 className="text-[15px] font-semibold tracking-[-0.015em]">
          Spending by Category
        </h2>

        {/* The gap is tight: every pixel the ring doesn't take is a pixel of
             gutter between a category and its amount, and the app's real labels
             ("Entertainment") run longer than the mockup's ("Fun"). */}

        {byCategory.length > 0 ? (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-[14px] gap-y-4">
              {/* 112px at the normal size, and 7em, so the ring grows with the
                  type it holds (see SavedVsSpentCard). */}
              <div className="relative h-[max(112px,7em)] w-[max(112px,7em)] shrink-0 text-[16px]">
                <DonutChart slices={byCategory} size={112} thickness={12} className="h-full w-full" />
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  {/* To the cent, matching the per-category rows immediately to
                      the right. This was whole dollars on the grounds that a
                      chart label needn't be exact and the card above carries the
                      precise figure — but the rows it sits beside are in this
                      same card and do show cents, so "$110" read as disagreeing
                      with the $70.60 + $38.90 next to it. */}
                  {spentSize !== null && (
                    <span
                      className="num font-medium leading-none"
                      style={{ fontSize: spentSize }}
                    >
                      <AnimatedNumber
                        value={spent}
                        prefix="$"
                        decimals={2}
                        memoryKey="tracker.categorySpent"
                      />
                    </span>
                  )}
                  <span className="mt-1.5 text-[12px] font-medium uppercase tracking-[0.07em] text-ink-3">
                    Spent
                  </span>
                </div>
              </div>

              {/* Same flexible column as the card above: it fills the width left
                  after the ring and may shrink to nothing, so long custom
                  category names wrap to two lines rather than pushing the
                  amounts out or dropping the whole list under the ring. */}
              <dl className="flex min-w-[7.5em] flex-1 flex-col gap-y-[9px] text-[16px]">
                {byCategory.map((c) => (
                  <div
                    key={c.name}
                    className="flex flex-wrap items-baseline justify-between gap-x-[8px] gap-y-[1px]"
                  >
                    {/* Names wrap to two lines before an ellipsis; the amount
                        is whole and drops to its own line if the name would be
                        left with less than a word (ADR 0035). */}
                    <dt className="flex min-w-[max(4.25rem,4.25em)] flex-1 basis-[max(4.25rem,4.25em)] items-baseline gap-[6px]">
                      <span
                        className="h-[7px] w-[7px] shrink-0 self-center rounded-[20px]"
                        style={{ background: c.color }}
                        aria-hidden="true"
                      />
                      <span className="line-clamp-2 min-w-0 break-words text-[12px] leading-[1.25] text-ink-2">
                        {c.name}
                      </span>
                    </dt>
                    <dd className="num ml-auto max-w-full shrink-0 break-words text-right text-[12px] font-medium text-ink">
                      {formatMoney(c.value)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            {spentSize === null && (
              <p className="num mt-3 text-[13px] font-medium text-ink-2">
                {spentText} spent in total
              </p>
            )}
          </>
        ) : (
          /* The live case: income logged, nothing spent. The + is on this
             screen, so sending the reader to the Transactions page to do what a
             button here already does was a detour. */
          <p className="mt-4 text-[13px] leading-relaxed text-ink-3">
            No expenses yet this {emptyNoun}. Tap + to add one.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
