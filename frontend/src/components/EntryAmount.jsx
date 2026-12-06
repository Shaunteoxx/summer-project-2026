import { useRef } from "react";

import { cn, formatMoney, rowAmount } from "@/lib/utils";
import { useTextScale } from "@/hooks/useTextScale";
import { fitBesideCss } from "@/lib/fit";

/**
 * An entry's figure at the end of a list row: a green plus for income, and for
 * a bill friends paid back more than (the extra is what it brought in);
 * otherwise what it cost, signed, in ink.
 *
 * Expenses are ink, not red. Spending is the normal case in a spending
 * tracker, and red has to still mean "over budget" when it appears.
 *
 * Used by Transactions, Home's Recent list and the calendar's day sheet, so an
 * entry reads the same in all three.
 *
 * It is never broken or cut (ADR 0035): it steps down to 12px beside the row's
 * text, then takes its own line, full size again. The row it sits in has to
 * wrap, be the size container (CONTAINER) and hold a 34px tile, two 12px gaps
 * and text that keeps `nameRoom`.
 */
/**
 * What a name keeps in the app's entry lists (ADR 0041): 5em of its own text,
 * so words stay whole at large text sizes. Pass it as `nameRoom` and give the
 * text column the same min-width.
 */
export const NAME_ROOM = "max(5rem, 5em)";

export default function EntryAmount({ entry, nameRoom = "5rem" }) {
  const { gain, value } = rowAmount(entry);
  const text = `${gain ? "+" : "−"}${formatMoney(value)}`;
  const probe = useRef(null);
  const scale = useTextScale(probe);
  return (
    <>
      {/* What useTextScale reads. Out of flow, so it takes no room. */}
      <span ref={probe} aria-hidden="true" className="invisible absolute text-[16px]" />
      <span
        className={cn(
          "num ml-auto max-w-full shrink-0 break-words font-medium",
          gain ? "text-positive" : "text-ink"
        )}
        style={{ fontSize: fitBesideCss(text, { max: 15, reserve: `(58px + ${nameRoom})`, scale }) }}
      >
        {text}
      </span>
    </>
  );
}
