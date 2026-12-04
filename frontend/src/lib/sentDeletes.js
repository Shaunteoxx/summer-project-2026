// The deletes sent this session and not refused, by id. It outlives the page:
// Transactions can be left and reopened, and fetch the ledger again, before the
// server has answered. An id stays after the server agrees, since a list asked
// before then can be answered after, row and all.
const sent = new Set();
const listeners = new Set();

const settled = (id, ok) => listeners.forEach((listener) => listener(id, ok));

export const isSentDelete = (id) => sent.has(id);

/** Send a delete with `send(id)`, hiding the row until the server refuses. */
export function sendDelete(id, send) {
  sent.add(id);
  return send(id).then(
    (answer) => {
      settled(id, true);
      return answer;
    },
    (error) => {
      sent.delete(id);
      settled(id, false);
      throw error;
    }
  );
}

/** `listener(id, ok)` for each answered delete. Returns the unsubscribe. */
export function onDeleteSettled(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Start over, as a new session does. For tests. */
export function forgetSentDeletes() {
  sent.clear();
}
