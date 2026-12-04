import { createContext, useContext, useCallback, useMemo, useRef, useState } from "react";
import ToastViewport from "@/components/ToastViewport";
import { pausableTimer } from "@/lib/pausableTimer";

const ToastContext = createContext(null);
const MAX_VISIBLE = 3;

let idCounter = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  // Each toast's clock: id -> { timer, holds, onPause, onResume }. `holds` is
  // who is keeping it open (the pointer, focus); while there is any, the timer
  // is paused.
  const clocks = useRef(new Map());

  // The ids on screen, oldest first, so one pushed out by a newer toast is
  // dismissed properly rather than left behind with a clock still running.
  const live = useRef([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    live.current = live.current.filter((x) => x !== id);
    const clock = clocks.current.get(id);
    if (clock) {
      clock.timer.cancel();
      clocks.current.delete(id);
      // Gone while held: nothing is left to send the pointer-leave or blur
      // that would let the owner's clock go on, so say so now.
      if (clock.holds.size > 0) clock.onResume?.();
    }
  }, []);

  /**
   * Hover and focus each stop a toast's clock, and it carries on with what was
   * left once neither holds it — a toast with an Undo in it can't time out
   * under someone who is reaching for it. The owner hears about both, so a
   * clock of its own (a delete waiting on the Undo) can stop with it.
   */
  const hold = useCallback(
    (id, source, on) => {
      const clock = clocks.current.get(id);
      if (!clock) return;
      const wasHeld = clock.holds.size > 0;
      if (on) clock.holds.add(source);
      else clock.holds.delete(source);
      const held = clock.holds.size > 0;
      if (held && !wasHeld) {
        clock.timer.pause();
        clock.onPause?.();
      } else if (!held && wasHeld) {
        // The owner first, so its clock is the one that runs out first.
        clock.onResume?.();
        clock.timer.resume();
      }
    },
    []
  );

  /**
   * show("message") or show({ message, variant, duration, action }).
   * `action` = { label, onClick } renders a button (e.g. Undo) instead of a close X.
   * duration 0 keeps the toast until dismissed manually. `onPause` and
   * `onResume` are told when hover or focus stops and restarts its clock.
   */
  const show = useCallback(
    (opts) => {
      const {
        message,
        variant = "info",
        duration = 3000,
        action,
        onPause,
        onResume,
      } = typeof opts === "string" ? { message: opts } : opts;

      const id = ++idCounter;
      setToasts((prev) => [...prev, { id, message, variant, action }].slice(-MAX_VISIBLE));
      live.current.push(id);

      if (duration > 0) {
        const clock = { timer: pausableTimer(() => dismiss(id)), holds: new Set(), onPause, onResume };
        clock.timer.start(duration);
        clocks.current.set(id, clock);
      }
      // The list shows the newest few: the oldest is dismissed, not just hidden.
      while (live.current.length > MAX_VISIBLE) dismiss(live.current[0]);
      return id;
    },
    [dismiss]
  );

  const success = useCallback((message, opts) => show({ message, variant: "success", ...opts }), [show]);
  const error = useCallback((message, opts) => show({ message, variant: "error", ...opts }), [show]);
  const info = useCallback((message, opts) => show({ message, variant: "info", ...opts }), [show]);

  // The same object from one toast to the next, so an effect that depends on
  // `toast` doesn't run again because it showed one.
  const value = useMemo(
    () => ({ show, success, error, info, dismiss }),
    [show, success, error, info, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} onHold={hold} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
