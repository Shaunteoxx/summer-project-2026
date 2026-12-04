import { cn } from "@/lib/utils";
import { fitCss } from "@/lib/fit";

/**
 * One label and its amount in a chart's legend (the Tracker's two donut
 * cards). The label wraps to two lines before it gives up anything; given
 * `text` and `max`, the amount steps down to 12px as the column narrows, and
 * when even that leaves the label less than a word the amount drops to its own
 * line (ADR 0035). `swatch` is the legend colour; a row with none (a total)
 * keeps the gap so the labels line up. `swatchClass` sets the swatch's size
 * and shape.
 */
export default function LegendRow({
  label,
  swatch,
  swatchClass = "h-[9px] w-[9px] rounded-[3px]",
  amount,
  text,
  max,
  className,
  labelClass = "text-ink-2",
  measure,
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-[8px] gap-y-[1px]">
      <dt className="flex min-w-[max(4.25rem,4.25em)] flex-1 basis-[max(4.25rem,4.25em)] items-baseline gap-[6px]">
        <span
          className={cn("shrink-0 self-center", swatchClass)}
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
        style={max ? { fontSize: fitCss(text, { max, reserve: 76 }) } : undefined}
      >
        {amount}
      </dd>
    </div>
  );
}
