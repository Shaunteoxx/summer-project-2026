import { useEffect, useLayoutEffect, useRef } from "react";
import { Trash2, X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The remove control on every managed list — friends, bank accounts,
 * categories and repeating entries — so deleting works the same way wherever
 * you do it.
 *
 * Two taps. The grey bin arms it; the row then shows a red bin that commits,
 * beside a ✕ that backs out.
 *
 * The three lists used to do this three ways: a bin that turned into a red ✓
 * and a ✕, the same pair behind a ✕ (so one glyph both started a delete and
 * cancelled it), and a bin that turned into "✓ Sure?" with no way back. The
 * confirm is a word because a lone tick beside a cross doesn't say which of
 * them deletes; the ✕ stays because an armed delete you can't step back from
 * is a trap.
 *
 * The confirm was the word "Remove" until it pushed a Friends row onto a
 * second line on an iPhone (ADR 0045). It is a red bin now: the same 44px
 * square as the ✕, so the armed row is no wider than two icons. A bin still
 * can't be mistaken for "keep", so the reason the word was chosen holds.
 *
 * The parent owns which row is armed, so arming one disarms any other.
 */
export default function ConfirmRemove({ name, armed, onArm, onConfirm, onCancel, disabled }) {
  const binRef = useRef(null);
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);
  const wasArmed = useRef(armed);

  // A confirmed removal takes the row, and the focused button with it, so focus
  // would fall to <body>. Hand it to the next row's control (the one before if
  // this was the last), else the sheet's first control. Layout cleanup, because
  // the row is still attached then and the next one can be found from it.
  useLayoutEffect(
    () => () => {
      const active = document.activeElement;
      const mine = [binRef.current, confirmRef.current, cancelRef.current];
      if (!active || !mine.includes(active)) return;
      const row = active.closest("li");
      const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
      const dialog = active.closest('[role="dialog"]');
      const ENABLED = "button:not([disabled]), a[href], input:not([disabled])";
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const target = neighbour?.isConnected
          ? neighbour.querySelector(ENABLED)
          : dialog?.isConnected
            ? dialog.querySelector(ENABLED)
            : null;
        target?.focus({ preventScroll: true });
      });
    },
    []
  );

  // Arming swaps the bin for other buttons (and backing out swaps it back), so
  // the pressed control unmounts and focus would fall to <body>. Move it to the
  // replacement, but only when it was lost: arming another row disarms this one
  // while focus is somewhere that's still on screen.
  useEffect(() => {
    if (wasArmed.current === armed) return;
    wasArmed.current = armed;
    if (document.activeElement !== document.body) return;
    (armed ? confirmRef : binRef).current?.focus({ preventScroll: true });
  }, [armed]);

  if (!armed) {
    return (
      <button
        ref={binRef}
        type="button"
        onClick={onArm}
        disabled={disabled}
        aria-label={`Remove ${name}`}
        className="touch-manipulation select-none -my-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-ink-3 transition-colors duration-base ease-out hover:bg-negative/[0.08] active:bg-negative/[0.14] hover:text-negative disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Trash2 aria-hidden="true" className="h-4 w-4" />
      </button>
    );
  }

  return (
    <span className="flex shrink-0 items-center gap-1">
      <button
        ref={confirmRef}
        type="button"
        onClick={onConfirm}
        disabled={disabled}
        aria-label={`Yes, remove ${name}`}
        className={cn(
          "touch-manipulation select-none -my-1 flex h-11 w-11 items-center justify-center rounded-sm bg-negative/[0.08] text-negative transition-colors duration-base ease-out hover:bg-negative/[0.14] active:bg-negative/[0.2] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-negative"
        )}
      >
        <Trash2 aria-hidden="true" className="h-4 w-4" />
      </button>
      <button
        ref={cancelRef}
        type="button"
        onClick={onCancel}
        disabled={disabled}
        aria-label={`Keep ${name}`}
        className="touch-manipulation select-none -my-1 flex h-11 w-11 items-center justify-center rounded-sm text-ink-3 transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 hover:text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </span>
  );
}
