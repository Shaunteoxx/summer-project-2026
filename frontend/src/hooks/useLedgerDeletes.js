import { useCallback, useEffect, useRef, useState } from "react";

import { removeTransaction, removeTransfer } from "@/api/endpoints";
import { ruleFor } from "@/components/RepeatBadge";
import { useDemoGuard } from "@/hooks/useDemoGuard";
import { useRecurring } from "@/hooks/useRecurring";
import { useToast } from "@/hooks/useToast";
import { rowKey } from "@/lib/ledger";
import { focusRow, hopToUndo, neighbourKey } from "@/lib/ledgerFocus";
import { pausableTimer } from "@/lib/pausableTimer";
import { isSentDelete, onDeleteSettled, sendDelete } from "@/lib/sentDeletes";

const DELETE_GRACE_MS = 10000;

/**
 * What the undo toast says after a delete.
 *
 * Deleting one row a repeating entry wrote leaves the rule alone — it has
 * already moved past that date and won't write it again. The trash button looks
 * the same on every row, though, so without saying so a skipped month reads as
 * possibly cancelling the rent for good.
 */
export function deletedMessage(transaction, rules) {
  const rule = ruleFor(transaction, rules);
  if (!rule || rule.paused) return "Transaction deleted";
  const next = rule.frequency === "weekly" ? "next week" : "next month";
  return `Deleted this one. ${rule.description} still repeats ${next}.`;
}

/**
 * Deleting from TransactionsPage's ledger. A transaction or a transfer leaves
 * at once and is sent once its undo window closes (ADR 0024), and is put back
 * if the server refuses.
 *
 * Takes the page's two list setters with the lists, `land`, which highlights
 * a row that comes back, and `onSettled`, called once a delete has been sent
 * and answered (or refused), since the server's totals have changed by then, and
 * `onSettledElsewhere(ok)`, called when a delete sent by an earlier visit to the
 * page is answered. Hands back the two handlers, `swipedId`,
 * the row the last swipe deleted, for the exit animation, and `isDeleting`, so
 * a reload can leave out rows deleted here that the server may still list.
 *
 * One clock runs a delete and its toast. The toast stops it while hovered or
 * focused (onPause/onResume), so the delete waits with it and an Undo is never
 * on screen after the delete has gone. A delete from the keyboard moves focus
 * to the neighbouring row, and an Undo from the keyboard to the returned one.
 */
export function useLedgerDeletes({
  transactions,
  setTransactions,
  transfers,
  setTransfers,
  land,
  onSettled,
  onSettledElsewhere,
}) {
  const toast = useToast();
  const guard = useDemoGuard();
  const { rules } = useRecurring();
  // Deletes still in their 10s undo window:
  // id -> { timer, send, dismiss }, the timer a pausableTimer.
  const pendingDeletes = useRef(new Map());
  // Ids this visit to the page has sent, which it puts back or counts itself.
  const sentHere = useRef(new Set());
  const elsewhere = useRef(onSettledElsewhere);
  useEffect(() => {
    elsewhere.current = onSettledElsewhere;
  });
  useEffect(
    () =>
      onDeleteSettled((id, ok) => {
        if (!sentHere.current.has(id)) elsewhere.current?.(ok);
      }),
    []
  );
  // Where focus goes once the render after a delete or an Undo has landed:
  // { key, toastId? }. Held in a ref, with a counter to run the effect.
  const focusWant = useRef(null);
  const [focusTick, setFocusTick] = useState(0);
  const hops = useRef(new Set());
  const askFocus = (want) => {
    focusWant.current = want;
    setFocusTick((n) => n + 1);
  };
  useEffect(() => {
    const want = focusWant.current;
    if (!want) return;
    focusWant.current = null;
    const el = focusRow(want.key);
    if (el && want.toastId != null) hops.current.add(hopToUndo(el, want.toastId));
  }, [focusTick]);
  // The row deleted by swiping, if the last delete was one. Read by the exit
  // animation through AnimatePresence, since a removed row can't take props.
  const [swipedId, setSwipedId] = useState(null);

  // On unmount, commit any deletes still in their undo window so they aren't
  // lost, and take their Undo toasts down with them (ADR 0031).
  useEffect(() => {
    const pending = pendingDeletes.current;
    const hopping = hops.current;
    return () => {
      // Emptied first: dismissing a toast must not find its delete pending.
      const leaving = [...pending];
      pending.clear();
      leaving.forEach(([id, { timer, send, dismiss, refused }]) => {
        timer.cancel();
        sendDelete(id, send).catch(refused);
        dismiss();
      });
      hopping.forEach((stop) => stop());
      hopping.clear();
    };
  }, []);

  const isDeleting = useCallback(
    (id) => pendingDeletes.current.has(id) || isSentDelete(id),
    []
  );

  // Optimistically remove, then commit the server delete after a 10s undo
  // window. `from` is the bin that was pressed, when it was from the keyboard.
  const deleteWithUndo = ({ list, setList, id, send, message, failure, keyOf, from }) => {
    const index = list.findIndex((row) => row._id === id);
    if (index === -1) return;
    const removed = list[index];
    const neighbour = from ? neighbourKey(from) : null;

    const restore = () =>
      setList((prev) => {
        if (prev.some((row) => row._id === id)) return prev;
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, removed);
        return next;
      });

    setList((prev) => prev.filter((row) => row._id !== id));

    let toastId;
    const refused = () => toast.error(failure);
    const pending = {
      send,
      refused,
      dismiss: () => toast.dismiss(toastId),
    };
    // The window closing: send the delete and take Undo down with it, so Undo
    // is never on screen once the delete has gone.
    const commit = () => {
      pendingDeletes.current.delete(id);
      sentHere.current.add(id);
      toast.dismiss(toastId);
      sendDelete(id, send)
        .catch(() => {
          restore();
          refused();
        })
        .finally(() => onSettled?.());
    };
    pending.timer = pausableTimer(commit);
    pending.timer.start(DELETE_GRACE_MS);
    toastId = toast.show({
      message: message(removed),
      variant: "info",
      duration: DELETE_GRACE_MS,
      // The toast stops its own clock while hovered or focused; this one
      // stops and restarts with it.
      onPause: () => pending.timer.pause(),
      onResume: () => {
        if (pendingDeletes.current.has(id)) pending.timer.resume();
      },
      action: {
        label: "Undo",
        onClick: ({ keyboard = false } = {}) => {
          const live = pendingDeletes.current.get(id);
          if (live) {
            live.timer.cancel();
            pendingDeletes.current.delete(id);
          }
          restore();
          land(keyOf(removed));
          if (keyboard) askFocus({ key: keyOf(removed) });
        },
      },
    });
    pendingDeletes.current.set(id, pending);
    if (from) askFocus({ key: neighbour, toastId });
  };

  const handleDelete = (id, { swiped = false, from } = {}) => {
    if (guard()) return;
    setSwipedId(swiped ? id : null);
    deleteWithUndo({
      list: transactions,
      setList: setTransactions,
      id,
      send: removeTransaction,
      message: (removed) => deletedMessage(removed, rules),
      failure: "Couldn't delete transaction. Please try again.",
      keyOf: rowKey,
      from,
    });
  };

  const handleDeleteTransfer = (id, { from } = {}) => {
    if (guard()) return;
    deleteWithUndo({
      list: transfers,
      setList: setTransfers,
      id,
      send: removeTransfer,
      message: () => "Transfer removed",
      failure: "Couldn't remove that transfer. Please try again.",
      keyOf: (removed) => removed._id,
      from,
    });
  };

  return { handleDelete, handleDeleteTransfer, swipedId, isDeleting };
}
