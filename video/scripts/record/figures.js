// What the app should be showing, worked out from its own API answers, so a
// recording never goes out with a screen that disagrees with them.

// The app's money format (frontend/src/lib/utils.js formatMoney).
export function formatMoney(value) {
  const minus = value < 0 && Math.round(-value * 100) > 0 ? '-' : '';
  const digits = Math.abs(value).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${minus}$${digits}`;
}

export const screenText = ({ hero, budget, spent, remaining, streak }) => ({
  hero: formatMoney(hero),
  today: `${formatMoney(spent)} of ${formatMoney(budget)}`,
  remaining: `${formatMoney(remaining)} left to spend today`,
  count: String(streak),
});

export function checkScreen(shot, onScreen, figures) {
  const wrong = Object.entries(screenText(figures))
    .filter(([name, text]) => onScreen[name] !== text)
    .map(([name, text]) => `${name} reads "${onScreen[name]}", the app answered "${text}"`);
  if (wrong.length) throw new Error(`${shot}: ${wrong.join('; ')}`);
}

// The Friends leaderboard's rows as drawn, against the app's answer: the same
// people in the same order, and each rate the way FriendsPage writes it.
export function checkLeaderboard(onScreen, leaderboard) {
  const read = ({ rank, name, you, rate }) => `${rank} ${name}${you ? ' (You)' : ''} ${rate}`;
  const seen = onScreen.map(read).join(', ');
  const answered = leaderboard
    .map((p, i) => read({ rank: i + 1, name: p.username, you: p.isMe, rate: `${p.percentageSaved}%` }))
    .join(', ');
  if (seen !== answered) throw new Error(`friends: the leaderboard reads "${seen}", the app answered "${answered}"`);
}

// The row a repeating entry wrote, as Transactions draws it (LedgerRow,
// EntryAmount, RepeatBadge), against the app's answer.
export function checkRepeatRow(onScreen, entries, rules) {
  const written = entries.filter((entry) => entry.recurringId);
  if (written.length !== 1) throw new Error(`phone-plan: the app answered ${written.length} entries from a repeating rule, not 1`);
  const [{ description, amount, recurringId }] = written;
  const rule = rules.find((r) => String(r.id) === String(recurringId));
  const read = ({ name, amount, badge }) => `${name} ${amount} ${badge}`;
  const seen = read(onScreen);
  const answered = read({
    name: description,
    amount: `−${formatMoney(amount)}`,
    badge: { monthly: 'Monthly', weekly: 'Weekly' }[rule?.frequency],
  });
  if (seen !== answered) throw new Error(`phone-plan: the row reads "${seen}", the app answered "${answered}"`);
}

// The budget period sheet as the video holds it: on the Allowance tab, under the
// app's own line.
const ALLOWANCE_LINE = 'One lump sum, spread over several months.';

export function checkPeriodSheet({ pressed, line }) {
  if (pressed !== 'Allowance') throw new Error(`period-sheet: the sheet is on ${pressed}, not Allowance`);
  if (line !== ALLOWANCE_LINE) throw new Error(`period-sheet: the line reads "${line}", not "${ALLOWANCE_LINE}"`);
}

// For a shot that must change nothing: any request that could write fails it.
export function checkNoWrites(shot, sent) {
  const writes = sent.filter(({ method }) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(typeof method === 'string' ? method.toUpperCase() : method));
  if (!writes.length) return;
  const named = writes.map(({ method, url }) => `${method} ${new URL(url).pathname}`).join(', ');
  throw new Error(`${shot}: the shot sent ${named}`);
}
