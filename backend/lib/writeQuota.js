import Transaction from "../models/Transaction.js";
import Transfer from "../models/Transfer.js";
import User from "../models/User.js";
import { localWallClock } from "./localTime.js";

// ADR 0044. The database is a shared 512 MB free tier, so no one account (or
// crowd of demo sandboxes) may fill it. Stored rows are transactions plus
// transfers. Only creating is ever refused: editing and deleting stay open so a
// full account can always make room.
export const STORED_CAP = 5000;
export const DAILY_CAP = 200;
export const DEMO_STORED_CAP = 300;

const grouped = (n) => n.toLocaleString("en-US");

/** Rows `user` has stored right now. */
async function storedCount(userId) {
  const [transactions, transfers] = await Promise.all([
    Transaction.countDocuments({ userId }),
    Transfer.countDocuments({ userId }),
  ]);
  return transactions + transfers;
}

/**
 * Ask to create `rows` new entries for `user`. Resolves to null when there is
 * room, or the plain-language reason to send with a 429 when there isn't.
 */
export async function refuseCreate(user, rows = 1, now = new Date()) {
  const cap = user.isDemo ? DEMO_STORED_CAP : STORED_CAP;
  if ((await storedCount(user._id)) + rows > cap) {
    return user.isDemo
      ? `This demo can hold ${grouped(cap)} entries. Delete some to add more.`
      : `You've reached the limit of ${grouped(cap)} stored entries. Delete some to add more.`;
  }
  if (user.isDemo) return null;
  return (await reserveToday(user, rows, now)) ? null : dailyMessage();
}

const dailyMessage = () =>
  `You've added ${grouped(DAILY_CAP)} entries today, the daily limit. It resets at midnight.`;

/**
 * Claim `rows` of today's allowance, atomically: two saves at once can't both
 * take the last slot. "Today" is the user's own calendar day (their stored time
 * zone, UTC when none), so the allowance resets at their local midnight. The
 * counter is keyed by that day, which makes the reset implicit: a new key
 * starts again from zero.
 *
 * Counts creations, not what's stored, so deleting an entry doesn't hand the
 * day's allowance back. Recurring entries never pass through here.
 */
async function reserveToday(user, rows, now) {
  const dayKey = (localWallClock(now, user.timezone) ?? localWallClock(now, "UTC")).dayKey;
  const sameDay = { $eq: ["$dailyWrites.dayKey", dayKey] };
  const used = { $cond: [sameDay, { $ifNull: ["$dailyWrites.count", 0] }, 0] };
  const claimed = await User.updateOne(
    {
      _id: user._id,
      $expr: { $lte: [{ $add: [used, rows] }, DAILY_CAP] },
    },
    [{ $set: { dailyWrites: { dayKey, count: { $add: [used, rows] } } } }],
    { updatePipeline: true }
  );
  return claimed.modifiedCount === 1;
}
