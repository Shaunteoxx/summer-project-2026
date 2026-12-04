import { formatMoney, rowAmount } from "@/lib/utils";
import { formatDay } from "@/lib/period";

/**
 * What a row's accessible name leaves out (ticket 52). The name stays
 * "Edit <description>" and this is its description: the figure, what it was
 * for, and when. (A repeating entry's row points at its own visible amount and
 * schedule line instead.) Fields a row doesn't have are left out rather than read as
 * blanks.
 */

/** "Spent $4.50" or "Received $20.00", the figure the row shows. */
const figure = (entry) => {
  const { gain, value } = rowAmount(entry);
  return `${gain ? "Received" : "Spent"} ${formatMoney(value)}`;
};

const joined = (parts) => parts.filter(Boolean).join(", ");

/**
 * What came back on a shared bill, as the row's meta line says it: "$20.00
 * back on $50.00", "$50.00 paid back in full" or "$20.00 of $50.00 paid back".
 * Null when nothing came back.
 */
export function paidBackText(t) {
  if (!(t.paidBack > 0)) return null;
  if (t.paidBack > t.amount) return `${formatMoney(t.paidBack)} back on ${formatMoney(t.amount)}`;
  if (t.paidBack === t.amount) return `${formatMoney(t.amount)} paid back in full`;
  return `${formatMoney(t.paidBack)} of ${formatMoney(t.amount)} paid back`;
}

/** A ledger row: amount, category, account, what came back, and the day. */
export function ledgerRowDescription(t, account) {
  const paidBack = paidBackText(t);
  // Days are keyed by their UTC date, as the day headers above the rows are.
  const day = t.date ? formatDay(String(t.date).slice(0, 10)) : null;
  return joined([figure(t), t.category, account?.name, paidBack, day]);
}
