import { useEffect, useRef } from "react";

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
 * A bottom sheet's focus: it moves in when the sheet opens and back to what
 * opened it when it closes; Tab stays inside (and brings back focus that fell
 * out, unless another overlay owns it); Escape closes. `view` names the inner
 * view on show (a list, a form, ...): when it changes, the control that was
 * pressed has unmounted, so focus goes to the first control of the new view,
 * and back to the control that opened a view when you return to it.
 */
export function useSheetFocus({ open, view, sheetRef, onClose }) {
  const previousFocusRef = useRef(null);
  const lastFocusRef = useRef(null);
  const openersRef = useRef(new Map());
  const viewRef = useRef(view);
  // Read onClose through a ref so the focus effect can depend on `open` alone.
  // Callers often pass a fresh onClose each render; keeping it in the deps
  // would re-run the effect on every keystroke and yank focus back to the
  // first focusable element (the close button).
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
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", track);
      document.removeEventListener("pointerdown", track, true);
      document.removeEventListener("click", track, true);
      openers.clear();
      // A sheet closed from an inner view reopens on its first; nothing pressed
      // in the last opening may count as an opener in the next.
      lastFocusRef.current = null;
      viewRef.current = undefined;
      previousFocusRef.current?.focus?.();
    };
  }, [open, sheetRef]);

  // An inner view changed (Repeating Entries' list to its form, and back).
  useEffect(() => {
    if (!open) return;
    const previous = viewRef.current;
    viewRef.current = view;
    if (previous === view || !sheetRef.current) return;
    const wanted = openersRef.current.get(view);
    // Going deeper remembers what was pressed to leave the old view, so coming
    // back lands on it. Coming back remembers nothing: the form's Save would
    // otherwise be where the next visit to that form starts.
    if (!wanted && lastFocusRef.current) openersRef.current.set(previous, lastFocusRef.current);
    openersRef.current.delete(view);
    const frame = requestAnimationFrame(() => {
      const focusable = sheetRef.current ? focusablesIn(sheetRef.current) : [];
      const opener = wanted && focusable.find((el) => signature(el, sheetRef.current) === wanted);
      (opener || focusable[0] || sheetRef.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, view, sheetRef]);
}
