import DonutChart from "@/components/DonutChart";
import AnimatedNumber from "@/components/AnimatedNumber";
import { Card, CardContent } from "@/components/ui/card";
import { formatMoney } from "@/lib/utils";
import { CONTAINER, fitCss, fitSize } from "@/lib/fit";

/**
 * Saved vs spent — a 104px ring on the left, the figures written out in a
 * flexible column on the right that stays beside the ring at any width.
 *
 * The previous version stacked a 260px-tall chart above a floating legend and
 * put *income* in the middle, so the two numbers the card is actually about
 * were only reachable by hovering an arc. Listing them frees the ring to shrink
 * to the size of a glance, and makes the hover tooltip redundant — which is why
 * there isn't one any more.
 *
 * Takes everything as props, so the design harness can render it without
 * TrackerPage's data plumbing.
 */
export default function SavedVsSpentCard({
  saved,
  spent,
  percentageSaved,
  hasData,
  colors,
  footnote,
  total = null,
  totalLabel = "Income",
  // A savings target turns this into a three-part ring. With no target there is
  // nothing to reserve, so the card keeps its original two slices and its
  // "Unspent" wording — which is accurate exactly when nothing is set aside.
  reserved = 0,
  left = null,
  percentLeft = 0,
  // Dollars spent past what was available (ADR 0038). Above zero the ring
  // names this instead of a percentage, which past -100% meant nothing.
  overBy = 0,
}) {
  // Drop empty slices: a lone 360° sector renders badly with rounded caps, and
  // a zero-value slice contributes nothing but a seam.
  const hasReserve = reserved > 0;
  // Order round the ring: what you can still spend, what is committed, what has
  // gone. Reading clockwise from the top that is best case to worst.
  const legend = hasReserve
    ? [
        ["Left to Spend", Math.max(left ?? 0, 0), colors.saved],
        ["Reserved", reserved, colors.reserved],
        ["Spent", spent, colors.spent],
      ]
    : [
        ["Unspent", saved, colors.saved],
        ["Spent", spent, colors.spent],
      ];
  const slices = legend
    .map(([name, value, fill]) => ({ name, value, fill }))
    .filter((s) => s.value > 0);
  const split = slices.length > 1;
  // One size for every figure in the column, set by the widest, so a short
  // amount never sits at a different size from the long one above it.
  const widest = [...legend.map(([, v]) => formatMoney(v)), total != null ? formatMoney(total) : ""].reduce(
    (a, b) => (b.length > a.length ? b : a),
    ""
  );
  // The headline fraction. Off the spendable budget once a target exists, which
  // is the base Home divides by — see the note on `spendable` in TrackerPage.
  const ringPercent = hasReserve ? percentLeft : percentageSaved;
  const ringLabel = hasReserve ? "Left" : "Unspent";
  const overspent = overBy > 0;
  const overText = formatMoney(overBy);
  // The amount is never cut: it steps down to 12px inside the ring, and past
  // what the ring's centre can hold it moves to its own line (ADR 0035).
  const overSize = fitSize(overText, 72, 18);
  const overFits = overSize !== null;

  return (
    <Card>
      {/* No title: the ring says 77% UNSPENT and the list names both figures,
          so a heading above them would only repeat what the card already reads
          out. Matches mockups §06, where this card carries no title either.

          "Unspent", not "Saved": this is a live period, so income minus
          spending is money not spent yet, not money set aside. Calling it
          saved put an apparent 3x win directly above a "Goal: set aside $300"
          footnote. The SavingsGoalCard below is the one place that answers
          "am I actually saving?", and it says "covers" for the same reason. */}
      {/* Everything inside this card is sized in px, not rem. The point of the
          card is that it survives any browser font size, and rem figures grow
          with that font until "$1,162.75" runs outside the card — it did, by
          16px at 399px wide and 95px at 320px. Fixed px sizes plus a wrapping
          label column (below) mean the pair can't overflow at any width or
          zoom. No breakpoint: Tailwind's sm: is 640px, above every
          phone, so a responsive variant here would only ever hit one case. */}
      <CardContent className="px-[20px] py-[22px]">
        {/* Ring and figures stay side by side at any width or browser-font
            size. No flex-wrap, so the figures can never drop under the ring; a
            fixed px ring that doesn't grow with the font; and a flexible figure
            column whose labels wrap (two lines, then an ellipsis) before the
            amounts give up anything. Sized
            down from the old 128px/25px/19px so the pair fits a 320px screen
            with a large font and still has room. */}
        {hasData ? (
          <div className="flex flex-wrap items-center justify-center gap-x-[14px] gap-y-4">
            <div
              data-testid="tracker-ring"
              // 104px at the normal size, and 6.5em: the ring is a container
              // for type, so it grows with the type instead of staying a
              // fixed circle that the figures spill out of.
              className="relative h-[max(104px,6.5em)] w-[max(104px,6.5em)] shrink-0 text-[16px]"
            >
              <DonutChart
                slices={slices}
                size={104}
                thickness={12}
                rounded={split}
                gap={split ? 12 : 0}
                className="h-full w-full"
              />
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                {overspent ? (
                  <>
                    {overFits && (
                      <span
                        className="num font-medium leading-none"
                        style={{ fontSize: overSize }}
                      >
                        {overText}
                      </span>
                    )}
                    <span className="mt-1 text-[12px] font-medium tracking-[0.02em] text-ink-3">
                      Overspent
                    </span>
                  </>
                ) : (
                  <>
                    <span className="num text-[22px] font-medium leading-none">
                      <AnimatedNumber value={ringPercent} suffix="%" memoryKey="tracker.ring" />
                    </span>
                    <span className="mt-1 text-[12px] font-medium uppercase tracking-[0.07em] text-ink-3">
                      {ringLabel}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* The figure column fills whatever width is left after the ring
                (flex-1) and is allowed to shrink to nothing (min-w-0). Each row
                is a wrapping flex line: the label gives way first (it wraps),
                the amount steps down to 12px, and only then does the amount
                drop to its own line (ADR 0035), so a long label or a large
                font can't push a figure off the card. */}
            <div
              // Room for a label and an amount side by side, in em so it grows
              // with the text: past what the card can spare, the figures go
              // under the ring rather than being squeezed beside it.
              className="min-w-[7.5em] flex-1 text-[16px]"
              style={CONTAINER}
            >
            <dl className="flex flex-col gap-y-[6px]">
              {/* Labels wrap to two lines; the amount beside them is never cut.
                  The period they cover is in the header. */}
              {legend.map(([label, value, swatch]) => (
                <Row
                  key={label}
                  label={label}
                  swatch={swatch}
                  amount={
                    <AnimatedNumber
                      value={value}
                      prefix="$"
                      decimals={2}
                      memoryKey={`tracker.legend.${label}`}
                    />
                  }
                  text={widest}
                  max={16}
                  className="font-medium text-ink"
                />
              ))}
              {/* The denominator, printed. The ring reads "77% Unspent" and
                  the two tiles at the foot of the page read "% of allowance" —
                  three percentages whose base appeared nowhere on the card. In
                  month mode you could add the two figures above yourself; in
                  term mode you couldn't get it anywhere on this page at all,
                  since the allowance card below is the whole term, not the
                  month's share of it.

                  A total, not a third headline: 15px and ink-2, under a rule,
                  so it reads as the figure the two above sum to. The label is
                  one word for the reason the two above are — the comment on
                  the padding records what happened when this card's contents
                  grew — and it swaps with the mode, because "Income" is a lie
                  in a cycle funded by a lump sum banked months ago. */}
              {total != null && (
                <>
                  <div
                    className="mt-[2px] border-t border-hairline"
                    aria-hidden="true"
                  />
                  <Row
                    label={totalLabel}
                    measure="donut-total-label"
                    amount={
                      <AnimatedNumber
                        value={total}
                        prefix="$"
                        decimals={2}
                        memoryKey="tracker.total"
                      />
                    }
                    text={widest}
                    max={13}
                    labelClass="text-ink-3"
                    className="font-medium text-ink-2"
                  />
                </>
              )}
            </dl>
              {overspent && !overFits && (
                <p className="num mt-[10px] break-words text-[13px] font-medium text-ink-2">
                  {overText} over
                </p>
              )}
              {/* The goal sits under the two figures it relates to rather than
                  full-width beneath the ring, where it read as a footnote to
                  the whole card. */}
              {footnote && (
                <p className="mt-[22px] text-[12px] leading-relaxed text-ink-3">
                  {footnote}
                </p>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Reached only from the design harness now: a period with nothing
                in it never gets this far, since the page short-circuits to one
                empty state. Kept honest anyway, and pointing at the + on this
                screen rather than at another page. */}
            <p className="text-[13px] leading-relaxed text-ink-3">
              Nothing logged yet. Tap + to add an entry.
            </p>
            {footnote && (
              <p className="mt-3 text-[12px] leading-relaxed text-ink-3">{footnote}</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * One label and its amount. The label wraps to two lines before it gives up
 * anything; the amount steps down to 12px as the column narrows, and when even
 * that leaves the label less than a word the amount drops to its own line
 * (ADR 0035). `swatch` is the legend colour; the total row has none and keeps
 * the gap so the labels line up.
 */
function Row({ label, swatch, amount, text, max, className, labelClass = "text-ink-2", measure }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-[8px] gap-y-[1px]">
      <dt className="flex min-w-[max(4.25rem,4.25em)] flex-1 basis-[max(4.25rem,4.25em)] items-baseline gap-[6px]">
        <span
          className="h-[9px] w-[9px] shrink-0 self-center rounded-[3px]"
          style={swatch ? { background: swatch } : undefined}
          aria-hidden="true"
        />
        <span
          data-measure={measure}
          className={`line-clamp-2 min-w-0 break-words text-[12px] leading-[1.25] ${labelClass}`}
        >
          {label}
        </span>
      </dt>
      <dd
        className={`num ml-auto max-w-full shrink-0 break-words text-right ${className}`}
        style={{ fontSize: fitCss(text, { max, reserve: 76 }) }}
      >
        {amount}
      </dd>
    </div>
  );
}
