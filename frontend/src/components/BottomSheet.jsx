import { useEffect, useId, useRef } from "react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { X } from "lucide-react";

import { useKeyboardInset } from "@/hooks/useKeyboardInset";

// framer-motion gives a pressable button tabindex="0" even when it is
// disabled, so the tabindex arm has to leave disabled controls out too.
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not(:disabled)';

// The sheet's tabbable controls in document order. Sorted because a selector
// list doesn't promise that order everywhere (jsdom groups by selector).
const focusablesIn = (root) =>
  [...root.querySelectorAll(FOCUSABLE)].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  );

// What identifies a control across a re-render that replaced its element: an
// explicit data-focus-key, else its id, label or text. Controls that share one
// (two rows both called "Edit Rent") are told apart by their order among them.
const nameOf = (el) =>
  el.getAttribute("data-focus-key") ||
  el.id ||
  el.getAttribute("aria-label") ||
  el.textContent.trim();
const signature = (el, sheet) => {
  const name = nameOf(el);
  if (el.hasAttribute("data-focus-key") || el.id || !sheet) return name;
  const same = focusablesIn(sheet).filter((c) => nameOf(c) === name);
  return `${name}#${Math.max(0, same.indexOf(el))}`;
};
// What a press lands on, as opposed to a span or icon inside the control.
const CONTROL = "button, a[href], input, select, textarea, [tabindex]";
// Another overlay that manages its own focus (the tour card, a toast's Undo).
const OTHER_OVERLAY = '[role="dialog"], [role="alertdialog"], [data-toast-viewport]';

/**
 * Mobile bottom sheet: slides up from the bottom, dims the page behind it,
 * and can be dismissed by dragging the handle down, tapping the backdrop,
 * or pressing Escape. Constrained to the phone-width app column.
 *
 * `view` names which inner view the sheet is showing (a list, a form, ...).
 * When it changes the control that was pressed has unmounted, so focus goes to
 * the first control of the new view, and back to the control that opened a view
 * when you return to it.
 */
export default function BottomSheet({
  open,
  onClose,
  title,
  children,
  closeLabel = "Close dialog",
  view,
}) {
  const sheetRef = useRef(null);
  const previousFocusRef = useRef(null);
  const titleId = useId();
  // On iOS the keyboard covers a fixed-position sheet rather than pushing it
  // up, so lift it by however much is covered and cap its height to what's
  // left. Always 0 on desktop, where nothing is covered.
  const { inset: keyboardInset, visibleHeight } = useKeyboardInset(open);
  const dragControls = useDragControls();
  const lastFocusRef = useRef(null);
  const openersRef = useRef(new Map());
  const viewRef = useRef(view);

  // Read onClose through a ref so the focus-management effect can depend on
  // `open` alone. Callers often pass a fresh onClose each render; keeping it in
  // the deps would re-run this effect on every keystroke and yank focus back to
  // the first focusable element (the close button).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement;
    // Remember the control last focused or pressed. Safari never focuses a
    // tapped button, so a press has to be recorded too, or the opener found on
    // returning to a view would be whatever had focus before the tap.
    const track = (e) => {
      const sheet = sheetRef.current;
      const el = e.target?.closest?.(CONTROL);
      if (sheet && el && sheet.contains(el) && !el.disabled) {
        lastFocusRef.current = signature(el, sheet);
      }
    };
    document.addEventListener("focusin", track);
    document.addEventListener("pointerdown", track, true);
    document.addEventListener("click", track, true);
    const openers = openersRef.current;
    const frame = requestAnimationFrame(() => {
      const first = sheetRef.current && focusablesIn(sheetRef.current)[0];
      (first || sheetRef.current)?.focus();
    });
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !sheetRef.current) return;
      const sheet = sheetRef.current;
      const focusable = focusablesIn(sheet);
      const active = document.activeElement;
      // Focus that has left the sheet (the focused control unmounted or went
      // disabled, so it fell to <body>) comes back in rather than going behind
      // it. Only the top sheet pulls, and an overlay with its own focus
      // handling (the tour card, a toast's Undo) is left alone.
      if (focusable.length && (!sheet.contains(active) || active === sheet)) {
        const modals = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
        const elsewhere = active?.closest?.(OTHER_OVERLAY);
        if (modals[modals.length - 1] !== sheet || (elsewhere && elsewhere !== sheet)) return;
        e.preventDefault();
        (e.shiftKey ? focusable.at(-1) : focusable[0]).focus();
        return;
      }
      if (!focusable.length) {
        e.preventDefault();
        sheetRef.current.focus();
      } else if (e.shiftKey && document.activeElement === focusable[0]) {
        e.preventDefault();
        focusable.at(-1).focus();
      } else if (!e.shiftKey && document.activeElement === focusable.at(-1)) {
        e.preventDefault();
        focusable[0].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", track);
      document.removeEventListener("pointerdown", track, true);
      document.removeEventListener("click", track, true);
      openers.clear();
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  // An inner view changed (Repeating Entries' list to its form, and back).
  useEffect(() => {
    if (!open) return;
    const previous = viewRef.current;
    viewRef.current = view;
    if (previous === view || !sheetRef.current) return;
    // Remember what was pressed to leave the old view, so coming back lands on it.
    if (lastFocusRef.current) openersRef.current.set(previous, lastFocusRef.current);
    const wanted = openersRef.current.get(view);
    openersRef.current.delete(view);
    const frame = requestAnimationFrame(() => {
      const focusable = sheetRef.current ? focusablesIn(sheetRef.current) : [];
      const opener = wanted && focusable.find((el) => signature(el, sheetRef.current) === wanted);
      (opener || focusable[0] || sheetRef.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, view]);

  // The field is usually focused before the keyboard finishes opening, so the
  // browser's own scroll-into-view happens against the old geometry. Redo it
  // once the sheet has been resized around the keyboard.
  useEffect(() => {
    if (!open || !keyboardInset) return;
    const focused = document.activeElement;
    if (focused && sheetRef.current?.contains(focused)) {
      focused.scrollIntoView({ block: "center" });
    }
  }, [open, keyboardInset]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          {/* Backdrop */}
          <motion.div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />

          {/* Sheet */}
          <motion.div
            ref={sheetRef}
            tabIndex={-1}
            className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-app outline-none"
            style={{ bottom: keyboardInset || undefined }}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
            drag="y"
            // With the keyboard up the body can scroll, and a drag listener on
            // the whole sheet would swallow that scroll before it ever reached
            // the content. Dragging then comes from the handle only. With no
            // keyboard nothing scrolls, so drag-anywhere stays as it was.
            dragListener={keyboardInset === 0}
            dragControls={dragControls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 1 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 120 || info.velocity.y > 600) onClose();
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-label={title ? undefined : "Dialog"}
          >
            <div
              className={`flex flex-col rounded-t-2xl border-t border-hairline bg-surface shadow-float ${
                keyboardInset ? "pb-2" : "pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
              }`}
              // Always capped, never sized to its content. A sheet that grows
              // past the viewport doesn't scroll — it grows off the *top*,
              // where there is nothing to scroll with, because the scroller
              // below never gets shorter than what's inside it. That is how a
              // form with enough custom categories in it loses its title, its
              // close button and its amount, with no way to reach them.
              //
              // With the keyboard up the cap is the measured strip left above
              // it; otherwise it's 92dvh, leaving the backdrop visible so the
              // sheet still reads as a sheet rather than a full screen.
              style={{
                maxHeight: keyboardInset ? `${visibleHeight - 8}px` : "92dvh",
              }}
            >
              {/* Drag handle */}
              <div
                className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-3 active:cursor-grabbing"
                onPointerDown={(e) => {
                  if (keyboardInset) dragControls.start(e);
                }}
              >
                <span className="h-1 w-9 rounded-full bg-hairline-strong/30" />
              </div>

              <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-1 pt-1">
                {title ? (
                  <h2 id={titleId} className="text-title">{title}</h2>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={closeLabel}
                  // A 32px circle in a 44px hit area; the negative margin
                  // keeps the header the size it was.
                  className="group -m-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full focus-visible:outline-none"
                >
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-ink-2 transition-colors duration-base ease-out group-hover:bg-surface-3 group-hover:text-ink group-active:bg-hairline-strong group-focus-visible:ring-2 group-focus-visible:ring-ring">
                    <X aria-hidden="true" className="h-5 w-5" />
                  </span>
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-3">
                {children}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
