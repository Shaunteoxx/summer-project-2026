// Where keyboard focus goes around a ledger delete and its Undo (ticket 55).
// A button that unmounts takes focus with it, to the page body, and the
// reader's place with that — so focus is put on a row instead. Rows are
// matched by `data-entry-key`, which LedgerRow and TransferRow both carry.

const rowSelector = (key) => `li[data-entry-key="${key}"]`;

/** The row beside the one `from` sits in: the next, else the previous, else null. */
export function neighbourKey(from) {
  const row = from?.closest?.("li[data-entry-key]");
  if (!row) return null;
  const rows = [...document.querySelectorAll("li[data-entry-key]")];
  const i = rows.indexOf(row);
  const next = rows[i + 1] ?? rows[i - 1];
  return next?.getAttribute("data-entry-key") ?? null;
}

/**
 * Focus the row with this key; with none (or none on screen — the last row was
 * deleted) the page heading, which is always there and tells a screen reader
 * where it is. Hands back the element focused.
 */
export function focusRow(key) {
  const el =
    (key != null && document.querySelector(rowSelector(key))) ||
    document.querySelector("[data-ledger-heading]");
  el?.focus();
  return el ?? null;
}

/**
 * Make Tab from `el` go to the Undo in toast `toastId`. That toast sits after
 * the whole page in tab order, and a month of rows is 75 presses away. One
 * press, from the row focus was just given to, and it lets go the moment focus
 * moves for any reason. Returns a function that lets go early.
 */
export function hopToUndo(el, toastId) {
  const stop = () => {
    document.removeEventListener("keydown", onKey, true);
    el.removeEventListener("blur", stop);
  };
  function onKey(e) {
    if (e.key !== "Tab" || e.shiftKey || document.activeElement !== el) return;
    const undo = document.querySelector(`[data-toast-id="${toastId}"] button`);
    if (!undo) return;
    e.preventDefault();
    undo.focus();
    stop();
  }
  document.addEventListener("keydown", onKey, true);
  el.addEventListener("blur", stop);
  return stop;
}

/** The options a bin's click passes on when it came from the keyboard. */
export const fromKeyboard = (e) =>
  e.detail === 0 ? { from: e.currentTarget } : {};
