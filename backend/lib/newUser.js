import Transaction from "../models/Transaction.js";

/**
 * Whether someone is a **new user**: they have never logged an income or
 * expense entry, in any period or mode (GLOSSARY.md, ADR 0002).
 *
 * Lifetime on purpose. Home used to decide this from the current budget period
 * alone, so the first day of every period greeted a user with months of history
 * as new. Transfers and accounts live outside the Transaction collection, so
 * neither makes someone a returning user.
 *
 * `periodEntries`, when the caller already holds the current period's entries,
 * skips the query: any entry there settles it.
 */
export async function isNewUser(userId, periodEntries = []) {
  if (periodEntries.length > 0) return false;
  return !(await Transaction.exists({ userId }));
}

/**
 * Where a user stands, in the two terms every screen uses: a new user, or a
 * returning one whose current budget period has no entries yet (**empty this
 * period**). With no period running there is nothing to be empty.
 */
export async function entryStanding(userId, { active, periodEntries = [] }) {
  const newUser = await isNewUser(userId, periodEntries);
  return {
    newUser,
    emptyThisPeriod: !newUser && Boolean(active) && periodEntries.length === 0,
  };
}
