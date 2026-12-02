import { useCallback, useEffect, useRef, useState } from "react";

import { removeTransaction, removeTransfer } from "@/api/endpoints";
import { ruleFor } from "@/components/RepeatBadge";
import { useDemoGuard } from "@/hooks/useDemoGuard";
import { useRecurring } from "@/hooks/useRecurring";
import { useToast } from "@/hooks/useToast";
import { rowKey } from "@/lib/ledger";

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
 * and answered (or refused), since the server's totals have changed by then. Hands back the two handlers, `swipedId`,
 * the row the last swipe deleted, for the exit animation, and `isDeleting`, so
 * a reload can leave out rows the server hasn't been told about yet.
 */
export function useLedgerDeletes({ transactions, setTransactions, transfers, setTransfers, land, onSettled }) {
  const toast = useToast();
  const guard = useDemoGuard();
  const { rules } = useRecurring();
  // Deletes still in their 10s undo window: id -> { timer, send, dismiss }.
  const pendingDeletes = useRef(new Map());
  // The row deleted by swiping, if the last delete was one. Read by the exit
  // animation through AnimatePresence, since a removed row can't take props.
  const [swipedId, setSwipedId] = useState(null);

  // On unmount, commit any deletes still in their undo window so they aren't
  // lost, and take their Undo toasts down with them (ADR 0031).
  useEffect(() => {
    const pending = pendingDeletes.current;
    return () => {
      pending.forEach(({ timer, send, dismiss }, id) => {
        clearTimeout(timer);
        send(id).catch(() => {});
        dismiss();
      });
      pending.clear();
    };
  }, []);

  const isDeleting = useCallback((id) => pendingDeletes.current.has(id), []);

  // Optimistically remove, then commit the server delete after a 10s undo window.
  const deleteWithUndo = ({ list, setList, id, send, message, failure, onUndone }) => {
    const index = list.findIndex((row) => row._id === id);
    if (index === -1) return;
    const removed = list[index];

    const restore = () =>
      setList((prev) => {
        if (prev.some((row) => row._id === id)) return prev;
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, removed);
        return next;
      });

    setList((prev) => prev.filter((row) => row._id !== id));

    const timer = setTimeout(() => {
      pendingDeletes.current.delete(id);
      send(id)
        .catch(() => {
          restore();
          toast.error(failure);
        })
        .finally(() => onSettled?.());
    }, DELETE_GRACE_MS);
    const toastId = toast.show({
      message: message(removed),
      variant: "info",
      duration: DELETE_GRACE_MS,
      action: {
        label: "Undo",
        onClick: () => {
          const pending = pendingDeletes.current.get(id);
          if (pending) {
            clearTimeout(pending.timer);
            pendingDeletes.current.delete(id);
          }
          restore();
          onUndone?.(removed);
        },
      },
    });
    pendingDeletes.current.set(id, { timer, send, dismiss: () => toast.dismiss(toastId) });
  };

  const handleDelete = (id, { swiped = false } = {}) => {
    if (guard()) return;
    setSwipedId(swiped ? id : null);
    deleteWithUndo({
      list: transactions,
      setList: setTransactions,
      id,
      send: removeTransaction,
      message: (removed) => deletedMessage(removed, rules),
      failure: "Couldn't delete transaction. Please try again.",
      onUndone: (removed) => land(rowKey(removed)),
    });
  };

  const handleDeleteTransfer = (id) => {
    if (guard()) return;
    deleteWithUndo({
      list: transfers,
      setList: setTransfers,
      id,
      send: removeTransfer,
      message: () => "Transfer removed",
      failure: "Couldn't remove that transfer. Please try again.",
      onUndone: (removed) => land(removed._id),
    });
  };

  return { handleDelete, handleDeleteTransfer, swipedId, isDeleting };
}
