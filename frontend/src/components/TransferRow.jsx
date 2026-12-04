import { useRef } from "react";
import { motion } from "framer-motion";
import { ArrowLeftRight, ArrowRight, Trash2 } from "lucide-react";

import { formatMoney } from "@/lib/utils";
import { useTextScale } from "@/hooks/useTextScale";
import { CONTAINER, fitBesideCss } from "@/lib/fit";
import LandTint from "@/components/LandTint";

// A name's length in letters, its wide ones counted twice.
const nameUnits = (name) => name.length + (name.match(/[MWmw]/g)?.length ?? 0);

/**
 * A move between the user's own accounts, recorded but never budgeted.
 * `landed` is the page's highlighted row; an undone delete lays the same tint
 * over this one that LedgerRow lays over an entry (ticket 83).
 */
export default function TransferRow({ transfer, from, to, landed, onDelete }) {
  const fromName = from?.name ?? "Removed Account";
  const toName = to?.name ?? "Removed Account";
  const amount = formatMoney(transfer.amount);
  const body = useRef(null);
  const scale = useTextScale(body);
  // The room the names keep before the amount gives way (ADR 0035). Each name
  // can take lines of its own, so it is what the longest one needs to stay
  // within two: more past 16 characters, and most for a long name of wide
  // letters (24 characters is the longest an account can have).
  const longest = Math.max(nameUnits(fromName), nameUnits(toName));
  const nameRoom = longest > 30 ? "11rem" : longest > 16 ? "7rem" : "5rem";
  return (
    <motion.li
      data-entry-key={transfer._id}
      // Where focus lands after a keyboard delete or Undo; not a tab stop.
      tabIndex={-1}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.25 } }}
      // Margins clear the sticky header and the dock when scrolled to, as an
      // entry row's do.
      className="relative flex items-center gap-1 overflow-hidden px-4 py-[13px] scroll-mt-[72px] scroll-mb-[var(--dock-clear)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div
        ref={body}
        // text-[16px] is what useTextScale reads; each child sets its own size.
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 text-[16px]"
        style={CONTAINER}
      >
        {/* Neutral tile, not a category colour: a transfer has no category,
            and tinting it would file it alongside spending. */}
        <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-sm bg-surface-2 text-ink-3">
          <ArrowLeftRight aria-hidden="true" className="h-4 w-4" />
        </span>
        <div className="flex-1" style={{ minWidth: nameRoom }}>
          {/* Wraps, so a long account name never pushes the arrow and the
              destination out of the row. The two are one item, so the arrow
              always starts the destination's line. */}
          <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[15px] font-medium tracking-[-0.01em] [overflow-wrap:anywhere]">
            {fromName}
            <span className="flex min-w-0 items-start gap-x-1.5">
              {/* mt centres it on the first line of a name that wraps. */}
              <ArrowRight aria-hidden="true" className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-3" />
              <span className="min-w-0">{toName}</span>
            </span>
          </p>
          <p className="mt-0.5 text-meta text-ink-3">
            Transfer · not spending
          </p>
        </div>
        {/* No sign and a quiet ink-3: a transfer is neither income nor
            spending, and signing it either way would suggest it moved the
            budget, which it never does. It is never cut: it steps down to
            12px beside the names (58px is the tile and the two gaps), then
            takes its own line, full size again. */}
        <span
          className="num ml-auto max-w-full shrink-0 break-words font-medium text-ink-3"
          style={{ fontSize: fitBesideCss(amount, { max: 15, reserve: `(58px + ${nameRoom})`, scale }) }}
        >
          {amount}
        </span>
      </div>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete transfer of ${amount}`}
        // The same 44px target as an entry row's bin, grown the same way: to
        // the right, into the row's own padding.
        className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-ink-3 transition-colors duration-base ease-out hover:bg-negative/[0.08] active:bg-negative/[0.14] hover:text-negative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Trash2 aria-hidden="true" className="h-4 w-4" />
      </button>
      <LandTint landed={landed} rowKey={transfer._id} />
    </motion.li>
  );
}
