import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeftRight, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import BottomSheet from "@/components/BottomSheet";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchAccountTotals } from "@/api/endpoints";
import { useAccounts } from "@/hooks/useAccounts";
import { cn, formatMoney, localToday } from "@/lib/utils";
import { CONTAINER, figureUnits, fitText } from "@/lib/fit";
import { roundMoney } from "@/lib/calc";
import { formatPeriodLabel } from "@/lib/period";
import { fadeUp } from "@/animations/variants";

// A column's figures are text-sm, 0.875rem. It is `base` wide until its longest figure needs
// more, takes up to half the row less the label's share, and past that the
// figure shrinks (see Figure). 0.62em a character, above fitText's usual, so a
// shrunk figure never touches its neighbour.
const FIGURE_REM = 0.875;
const FIGURE_EM = 0.62;
// ADR 0035: a figure steps down to 12px and no further. A column is never
// narrower than its longest figure at that size (the floor); when the row can't
// hold both floors and a readable name, the row wraps and the figures take their
// own line under the name.
const FLOOR_REM = 0.75;
const NAME_MIN = "6.5rem";
// Wider than FIGURE_EM: a semibold total is a little wider than a regular figure.
const FLOOR_EM = 0.66;
const floorWidth = (figures) =>
  // + 0.5rem: the gap Figure keeps from the column before it.
  `${+(Math.max(...figures.map(figureUnits)) * FLOOR_EM * FLOOR_REM + 0.5).toFixed(4)}rem`;
const columnWidth = (base, figures) => {
  const needs = Math.max(...figures.map(figureUnits)) * FIGURE_EM * FIGURE_REM;
  return `clamp(${base}px, ${+needs.toFixed(4)}rem, calc(50cqw - 36px))`;
};
// The same floor again, in em of the figure's own size. The rem and px widths
// above are fixed while the type inside them can be made bigger; this one grows
// with the type, so a bigger figure widens its column rather than printing over
// the next. At the normal size it is exactly the rem floor.
const floorEm = (units) => `calc(${units} * ${+(FLOOR_EM * (FLOOR_REM / FIGURE_REM)).toFixed(4)}em + ${+(0.5 / FIGURE_REM).toFixed(4)}em)`;

/**
 * Account Activity — what moved through each account this period.
 *
 * This shows two figures per account rather than one net. The net version
 * ("DBS +$1,175.20") answered no question anyone actually has: it isn't a
 * balance, isn't spending, and isn't actionable. Because that number needed
 * explaining, the card had to carry three extra rows reconciling it back to a
 * figure already on screen, plus a footnote walking back what the heading
 * implied. Splitting the net into the two numbers it was made from fixes it at
 * source — "$1,240 in, $64.80 out" needs no interpretation, and nothing here
 * resembles a balance, so the disclaimer disappears on its own.
 *
 * It lives on Transactions rather than Home because it's reference data, not
 * status: it summarises the period the list below is showing, and the Out
 * column is literally the sum of those rows.
 *
 * On the page it is one 44px row — how many accounts, what came in, what went
 * out — so the ledger starts near the top; the row opens the full card in a
 * bottom sheet.
 *
 * Renders nothing until the user has made an account.
 */
export default function AccountsCard({ onTransfer = null, refreshKey = 0 }) {
  const { hasAccounts } = useAccounts();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [headings, setHeadings] = useState(null);
  const stacked = useStacked(headings);

  // `refreshKey` is the page saying the ledger under this card changed — an
  // entry added or edited, a transfer made — so the sums are re-fetched.
  const load = useCallback(() => {
    if (!hasAccounts) return;
    setLoading(true);
    fetchAccountTotals(localToday())
      // A failure here costs this card, not the page it sits on.
      .catch(() => null)
      .then(setData)
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasAccounts, refreshKey]);

  useEffect(load, [load]);

  if (!hasAccounts) return null;

  // Skeleton on the first load only, the row's own height, so nothing jumps
  // when it lands. A refresh keeps the old figures up until the new ones land,
  // rather than blanking the row each time you log.
  if (loading && !data) {
    return (
      <div className="mt-3" data-testid="account-row-loading">
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }

  if (!data || !data.period) return null;

  // In and Out are derived, not stored: the API reports income, spent and the
  // two transfer directions separately. Transfers belong in the columns —
  // money genuinely moved through the account — and they cancel across
  // accounts, so the totals still reconcile to leftToSpend.
  //
  // Money friends paid back for a shared bill is In for the account it landed
  // in, while the whole bill stays Out of the one that paid it. That is what
  // the bank statements show, and Out − In still comes to the budget's figure.
  const toRow = (a) => ({
    ...a,
    in: roundMoney(a.income + (a.transfersIn ?? 0) + (a.paidBackIn ?? 0)),
    out: roundMoney(a.spent + (a.transfersOut ?? 0)),
  });

  // Archived accounts drop out once they have nothing left in the period.
  const rows = data.accounts.map(toRow).filter((a) => !a.archived || a.in || a.out);
  const unassigned = data.unassigned ? toRow(data.unassigned) : null;
  const { totals } = data;
  const overspent = totals.leftToSpend < 0;

  // Summed from the rows on screen rather than taken from the API, so the Total
  // line always equals what's directly above it.
  // Term mode: this month's share of a lump sum that has to last several.
  //
  // Deliberately NOT a row in the list. In the month the money actually arrives
  // it is already in an account, so a row would show it twice — $6,000 in from
  // DBS plus $1,000 "from your allowance", totalling $7,000 that never existed.
  // The columns stay what they say they are, money that moved, and the sentence
  // under the Total does the reconciling — which is what it already does for
  // the savings reserve.
  const funding = data.period.funding ?? null;
  const fundedBy = data.period.fundedBy ?? [];

  const shown = [...rows, ...(unassigned ? [unassigned] : [])];
  const totalIn = roundMoney(shown.reduce((n, a) => n + a.in, 0));
  const totalOut = roundMoney(shown.reduce((n, a) => n + a.out, 0));

  const money = (amount) => (amount ? formatMoney(amount) : "—");
  // Every figure a column prints, its total included.
  const inFigures = [...shown.map((a) => money(a.in)), formatMoney(totalIn)];
  const outFigures = [...shown.map((a) => money(a.out)), formatMoney(totalOut)];
  const columns = {
    "--in-width": columnWidth(84, inFigures),
    "--out-width": columnWidth(80, outFigures),
    "--in-floor": floorWidth(inFigures),
    "--out-floor": floorWidth(outFigures),
    "--in-grown": floorEm(Math.max(...inFigures.map(figureUnits))),
    "--out-grown": floorEm(Math.max(...outFigures.map(figureUnits))),
  };

  return (
    <>
      <motion.div variants={fadeUp} initial="initial" animate="animate">
        {/* The tour points here, at the row's own box. */}
        <div className="mt-3" data-tour="tx.accounts">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            className="flex min-h-11 w-full items-center justify-between gap-2 border-y border-hairline py-2 text-left text-meta text-ink-2 transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {/* Each figure holds together; past the row's width the line
                wraps between them rather than cutting one off. */}
            <span className="min-w-0">
              <span className="sr-only">Account Activity: </span>
              {rows.length} {rows.length === 1 ? "account" : "accounts"} ·{" "}
              <span className="num whitespace-nowrap font-medium text-positive">
                {signed("+", totalIn)}
              </span>{" "}
              ·{" "}
              <span className="num whitespace-nowrap font-medium">
                {signed("−", totalOut)}
              </span>
            </span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-3" />
          </button>
        </div>
      </motion.div>

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Account Activity">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* The sheet is a set of sums over one window, so it names it. */}
          <p className="min-w-0 text-meta text-ink-3">{formatPeriodLabel(data.period)}</p>
          {/* Transfers move money between the accounts listed right below,
              so this is where the action belongs. A filled secondary button
              rather than bare text, which read as another label.

              The sheet closes first: two stacked sheets would both answer
              Escape. */}
          {onTransfer && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setOpen(false);
                onTransfer();
              }}
              data-tour="tx.transfer"
              className="h-11 shrink-0 gap-1.5 px-3"
            >
              <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5" />
              Transfer
            </Button>
          )}
        </div>

          <div data-testid="account-columns" style={{ ...columns, ...CONTAINER }}>
            <div className="mt-3 flex flex-wrap justify-end border-b border-hairline pb-2">
              <span className="flex-1" style={{ minWidth: NAME_MIN }} />
              <span
                ref={setHeadings}
                className="flex max-w-full shrink-0 flex-wrap justify-end text-sm leading-none"
              >
                <span className="w-[max(var(--in-width),var(--in-floor),var(--in-grown))] text-right">
                  <span className="block text-overline uppercase text-ink-3">In</span>
                </span>
                <span className="w-[max(var(--out-width),var(--out-floor),var(--out-grown))] text-right">
                  <span className="block text-overline uppercase text-ink-3">Out</span>
                </span>
              </span>
            </div>

            <ul>
              {rows.map((a) => (
                <Row
                  key={a.id}
                  label={a.name}
                  color={a.color}
                  inAmt={a.in}
                  outAmt={a.out}
                  stacked={stacked}
                />
              ))}
              {unassigned && (
                <Row
                  label="Not Assigned"
                  inAmt={unassigned.in}
                  outAmt={unassigned.out}
                  stacked={stacked}
                />
              )}
            </ul>

            <div className="mt-1 flex flex-wrap justify-end border-t border-hairline pt-2.5">
              <span className="flex-1 text-sm font-semibold" style={{ minWidth: NAME_MIN }}>
                Total
              </span>
              <span className={cn("flex max-w-full shrink-0 flex-wrap justify-end", stacked && "w-full")}>
                <Figure column="in" stacked={stacked} className="font-semibold text-positive">
                  {formatMoney(totalIn)}
                </Figure>
                <Figure column="out" stacked={stacked} className="font-semibold">
                  {formatMoney(totalOut)}
                </Figure>
              </span>
            </div>
          </div>

          {/* Term mode only, and its job is to reconcile the columns rather
              than to restate the budget. In a cycle after the first nothing
              came in through an account, so "Total In $0.00" sits above a month
              that nonetheless has money to spend — that is the one thing this
              card cannot explain on its own. Outside term mode there is nothing
              to reconcile (Total In is the income, Total Out the spending) and
              Home already carries all three figures — the Allowance/In strip
              cell, Reserved, and leftToSpend as its hero — so the sentence was
              three duplicated numbers and it is gone.

              It also now states the whole subtraction. It used to narrate
              funding − reserved and then print leftToSpend, which is
              funding − reserved − spent: "$1,000.00 … minus $200.00 … that's
              $352.00". The missing term was the spending in the Out column
              directly above it.

              Spending comes from totals.spent, not the Out total: Out includes
              transfers between the user's own accounts, which cancel across
              rows and never touched the budget. The two agree whenever there
              were no transfers, which is most of the time.

              The first clause names where the money came from rather than
              explaining the In column. It used to say "of your allowance is
              this month's — it arrived earlier, so it isn't in the In column",
              which with the rest made three lines at phone width. Naming the
              categories answers the same question in a few words, and the
              categories are capped at two names so it stays at two lines. */}
          {funding != null && (
            <p className="mt-3 border-t border-hairline pt-3 text-meta text-ink-3">
              <b className="font-medium text-ink-2">{formatMoney(funding)}</b>
              {fundedBy.length > 0 && <> from {sourcesLabel(fundedBy)}</>} −{" "}
              {formatMoney(totals.reserved)} reserved − {formatMoney(totals.spent)}{" "}
              spent ={" "}
              {overspent ? (
                <b className="font-semibold text-negative">
                  {formatMoney(Math.abs(totals.leftToSpend))} over.
                </b>
              ) : (
                <b className="font-medium text-ink-2">
                  {formatMoney(totals.leftToSpend)} left.
                </b>
              )}
            </p>
          )}
      </BottomSheet>
    </>
  );
}

/**
 * Whether the In and Out columns have wrapped onto two lines, as read from
 * their headings; every row shares the headings' widths, so wraps when they do.
 * `pair` is the element holding the two.
 */
function useStacked(pair) {
  const [stacked, setStacked] = useState(false);
  // After every render, since new figures change the widths.
  useLayoutEffect(() => {
    if (!pair) return undefined;
    const [first, second] = pair.children;
    const read = () => setStacked(second.offsetTop > first.offsetTop);
    read();
    const watch = new ResizeObserver(read);
    for (const el of [pair, first, second]) watch.observe(el);
    return () => watch.disconnect();
  });
  return stacked;
}

/** The row's figure: signed, except a zero, which moved neither way. */
const signed = (sign, amount) => `${amount ? sign : ""}${formatMoney(amount)}`;

/** "Allowance", "Allowance and Gifts", "Allowance and 2 others". */
function sourcesLabel([first, ...rest]) {
  if (rest.length === 0) return first;
  if (rest.length === 1) return `${first} and ${rest[0]}`;
  return `${first} and ${rest.length} others`;
}

function Row({ label, color, inAmt, outAmt, stacked }) {
  return (
    <li className="flex flex-wrap justify-end py-2">
      <span
        className="flex flex-1 items-center gap-2 text-sm"
        style={{ minWidth: NAME_MIN }}
      >
        {color && (
          <span
            className="h-[9px] w-[9px] shrink-0 rounded-[3px]"
            style={{ background: color }}
          />
        )}
        <span className="min-w-0 line-clamp-2 break-words">{label}</span>
      </span>
      {/* An em-dash rather than $0.00 where nothing came in: the column stays
          scannable instead of filling with zeroes that mean "not applicable". */}
      <span className={cn("flex max-w-full shrink-0 flex-wrap justify-end", stacked && "w-full")}>
        <Figure column="in" stacked={stacked} className={inAmt ? "font-medium text-positive" : "text-ink-3"}>
          {inAmt ? formatMoney(inAmt) : "—"}
        </Figure>
        <Figure column="out" stacked={stacked} className={outAmt ? "font-medium" : "text-ink-3"}>
          {outAmt ? formatMoney(outAmt) : "—"}
        </Figure>
      </span>
    </li>
  );
}

// One amount cell: as wide as its column, with type that shrinks only when the
// figure is wider than that. Stacked, it has the line to itself and says whether
// it is In or Out (ADR 0041), as one text so VoiceOver reads the two together.
// The label drops above the amount where they don't fit side by side.
function Figure({ column, stacked, className, children }) {
  const wide =
    column === "in"
      ? "w-[max(var(--in-width),var(--in-floor),var(--in-grown))]"
      : "w-[max(var(--out-width),var(--out-floor),var(--out-grown))]";
  return (
    <span
      className={cn(
        "num max-w-full shrink-0 pl-2 text-right text-sm [container-type:inline-size]",
        stacked ? "w-full" : wide,
        className
      )}
    >
      <span
        className={cn("block", !stacked && "whitespace-nowrap")}
        style={fitText("figure", figureUnits(children), `${FIGURE_REM}rem`, {
          em: FLOOR_EM,
          min: `${FLOOR_REM}rem`,
        })}
      >
        {stacked ? `${column === "in" ? "In" : "Out"} ${children}` : children}
      </span>
    </span>
  );
}
