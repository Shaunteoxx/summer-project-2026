import { clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge has to be told about the custom type scale in
 * tailwind.config.js, because it cannot tell a font size named `caption` from a
 * colour named `caption`. Left to guess, it reads `text-caption text-ink-2` as
 * two classes fighting over the same property and drops the first — so every
 * <Label> rendered at the inherited 16px instead of 13px, and every
 * <CardDescription> at 16px instead of 12.5px, with the token nowhere in the
 * DOM to explain why. Any `text-*` size token added to tailwind.config.js has
 * to be listed here too.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "overline",
            "meta",
            "caption",
            "body",
            "amount",
            "title",
            "title-lg",
            "display",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function monthName(month) {
  return MONTH_NAMES[month] ?? "";
}

/**
 * What an entry counts for: the amount, less anything friends paid back on a
 * shared bill. The server budgets from the same figure (lib/entryFields.js
 * `spentAmount`), so every total on screen has to use this rather than
 * `amount`, or the list and the budget stop agreeing.
 */
export function countedAmount(t) {
  return Math.max(t.amount - (t.paidBack || 0), 0);
}

/**
 * Whatever friends paid back past the bill — a tip, a little extra. It counts
 * as income, not as a smaller expense (lib/entryFields.js `extraPaidBack`), so
 * income totals add it on.
 */
export function extraPaidBack(t) {
  return t.type === "expense" ? Math.max((t.paidBack || 0) - t.amount, 0) : 0;
}

/**
 * Income and counted spending over a list of entries — the same sums the
 * server's lib/budget.js `sumEntries` makes, money paid back past a bill
 * included as income.
 */
export function sumEntries(entries) {
  let income = 0;
  let spent = 0;
  for (const t of entries) {
    if (t.type === "income") income += t.amount;
    else {
      spent += countedAmount(t);
      income += extraPaidBack(t);
    }
  }
  return { income, spent };
}

/**
 * How an entry reads in a list: a plus in green for income and for a bill
 * paid back with extra on top, otherwise what it cost.
 */
export function rowAmount(t) {
  if (t.type === "income") return { gain: true, value: t.amount };
  const extra = extraPaidBack(t);
  if (extra > 0) return { gain: true, value: extra };
  return { gain: false, value: countedAmount(t) };
}

/** 1 -> "1st", 22 -> "22nd". Used wherever a repeating entry names its day. */
export function ordinal(n) {
  const suffix =
    n % 100 >= 11 && n % 100 <= 13
      ? "th"
      : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
  return `${n}${suffix}`;
}

/** Client's local calendar date as YYYY-MM-DD (avoids server-timezone drift). */
export function localToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

// SGD only for now, formatted the Singapore way. The locale is pinned rather
// than left to the runtime: `toLocaleString(undefined, …)` follows the reader's
// browser for separators, so a de-DE machine would render "$1.240,00" — our
// symbol, their decimal comma. In a money app that's an amount which reads as a
// different number.
//
// When a second currency is needed, this is the one place to change: swap the
// body for Intl.NumberFormat with { style: "currency", currency,
// currencyDisplay: "narrowSymbol" } and thread a stored ISO 4217 code through.
export const LOCALE = "en-SG";

/**
 * Whether `n` prints with a minus sign at `decimals` places. Anything that
 * rounds to zero prints unsigned: -0 and float dust (0.3 - 0.1 - 0.2) would
 * otherwise read as "-$0.00".
 */
export const showsMinus = (n, decimals = 2) =>
  n < 0 && Math.round(Math.abs(n) * 10 ** decimals) > 0;

/**
 * Group the thousands of a number still being typed. Only the first run of
 * digits changes, so a half-typed "1000." or "1000.50" stays as typed.
 * Display only: never feed the result back into Number().
 */
export const groupThousands = (text) =>
  text.replace(/\d+/, (digits) => Number(digits).toLocaleString(LOCALE));

/**
 * A figure's width in digits, for shrinking it to fit: a comma or point takes
 * about half of one.
 */
export const figureUnits = (text) => text.length - text.replace(/[^,.]/g, "").length / 2;

// A character's width in ems, rounded up so the estimate errs towards fitting:
// one tabular figure, and one character of a button label.
const FIGURE_EM = 0.57;
export const LABEL_EM = 0.56;

/**
 * Style that shrinks `chars` characters to the width of their size container,
 * never above `max` and, when given, never below `min`. The count is also set
 * as --{name}-chars.
 */
export function fitText(name, chars, max, { min, em = FIGURE_EM } = {}) {
  const count = `--${name}-chars`;
  const fit = `calc(100cqi / (var(${count}) * ${em}))`;
  return {
    [count]: chars,
    fontSize: min ? `clamp(${min}, ${fit}, ${max})` : `min(${max}, ${fit})`,
  };
}

export function formatMoney(value, currency = "$") {
  const n = Number(value) || 0;
  return `${showsMinus(n) ? "-" : ""}${currency}${Math.abs(n).toLocaleString(LOCALE, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
