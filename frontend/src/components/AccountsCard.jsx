import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeftRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchAccountTotals } from "@/api/endpoints";
import { useAccounts } from "@/hooks/useAccounts";
import { cn, figureUnits, fitText, formatMoney, localToday } from "@/lib/utils";
import { roundMoney } from "@/lib/calc";
import { formatPeriodLabel } from "@/lib/period";
import { fadeUp } from "@/animations/variants";

// A column's figures are text-sm, 0.875rem. It is `base` wide until its longest figure needs
// more, takes up to half the row less the label's share, and past that the
// figure shrinks (see Figure). 0.62em a character, above fitText's usual, so a
// shrunk figure never touches its neighbour.
const FIGURE_REM = 0.875;
const FIGURE_EM = 0.62;
const columnWidth = (base, figures) => {
  const needs = Math.max(...figures.map(figureUnits)) * FIGURE_EM * FIGURE_REM;
  return `clamp(${base}px, ${+needs.toFixed(4)}rem, calc(50% - 36px))`;
};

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
 * Renders nothing until the user has made an account.
 */
export default function AccountsCard({ onTransfer = null, refreshKey = 0 }) {
  const { hasAccounts } = useAccounts();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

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

  // Skeleton on the first load only. A refresh keeps the old figures up until
  // the new ones land, rather than blanking the card each time you log.
  if (loading && !data) {
    return (
      <Card>
        <CardContent className="space-y-3 p-[18px]">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
        </CardContent>
      </Card>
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
  const columns = {
    "--in-width": columnWidth(84, [...shown.map((a) => money(a.in)), formatMoney(totalIn)]),
    "--out-width": columnWidth(80, [...shown.map((a) => money(a.out)), formatMoney(totalOut)]),
  };

  return (
    <motion.div variants={fadeUp} initial="initial" animate="animate">
      <Card>
        <CardContent className="p-[18px]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-title">Account Activity</h2>
              {/* The card is a set of sums over one window and never says
                  which, and it sits far enough down the page that the heading
                  naming the month has scrolled away. */}
              <p className="mt-0.5 text-[12px] text-ink-3">
                {formatPeriodLabel(data.period)}
              </p>
            </div>
            {/* Transfers move money between the accounts listed right below,
                so this is where the action belongs — it used to be a
                full-width button competing with adding a transaction, which
                is a far more common thing to want.

                A filled secondary button rather than bare text. As ink-2 text
                with an icon it sat level with the period caption beside it and
                read as another label on the card; the well is what says
                "press me" without competing with the add button. */}
            {onTransfer && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onTransfer}
                data-tour="tx.transfer"
                className="shrink-0 gap-1.5 px-3 text-[12.5px]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Transfer
              </Button>
            )}
          </div>

          <div data-testid="account-columns" style={columns}>
            <div className="mt-3 flex border-b border-hairline pb-2">
              <span className="flex-1" />
              <span className="w-[var(--in-width)] text-right text-[10px] font-medium uppercase tracking-[0.07em] text-ink-3">
                In
              </span>
              <span className="w-[var(--out-width)] text-right text-[10px] font-medium uppercase tracking-[0.07em] text-ink-3">
                Out
              </span>
            </div>

            <ul>
              {rows.map((a) => (
                <Row key={a.id} label={a.name} color={a.color} inAmt={a.in} outAmt={a.out} />
              ))}
              {unassigned && (
                <Row label="Not Assigned" inAmt={unassigned.in} outAmt={unassigned.out} />
              )}
            </ul>

            <div className="mt-1 flex border-t border-hairline pt-2.5">
              <span className="min-w-0 flex-1 text-sm font-semibold">Total</span>
              <Figure column="in" className="font-semibold text-positive">
                {formatMoney(totalIn)}
              </Figure>
              <Figure column="out" className="font-semibold">
                {formatMoney(totalOut)}
              </Figure>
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
            <p className="mt-3 border-t border-hairline pt-3 text-[11.5px] leading-relaxed text-ink-3">
              <b className="font-medium text-ink-2">{formatMoney(funding)}</b> in
              {fundedBy.length > 0 && <> from {sourcesLabel(fundedBy)}</>}. Minus{" "}
              {formatMoney(totals.reserved)} reserved and {formatMoney(totals.spent)}{" "}
              spent,{" "}
              {overspent ? (
                <>
                  that&apos;s{" "}
                  <b className="font-semibold text-negative">
                    {formatMoney(Math.abs(totals.leftToSpend))}
                  </b>{" "}
                  over budget.
                </>
              ) : (
                <>
                  that&apos;s{" "}
                  <b className="font-medium text-ink-2">
                    {formatMoney(totals.leftToSpend)}
                  </b>{" "}
                  left to spend.
                </>
              )}
            </p>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

/** "Allowance", "Allowance and Gifts", "Allowance and 2 others". */
function sourcesLabel([first, ...rest]) {
  if (rest.length === 0) return first;
  if (rest.length === 1) return `${first} and ${rest[0]}`;
  return `${first} and ${rest.length} others`;
}

function Row({ label, color, inAmt, outAmt }) {
  return (
    <li className="flex py-2">
      <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        {color && (
          <span
            className="h-[9px] w-[9px] shrink-0 rounded-[3px]"
            style={{ background: color }}
          />
        )}
        <span className="truncate">{label}</span>
      </span>
      {/* An em-dash rather than $0.00 where nothing came in: the column stays
          scannable instead of filling with zeroes that mean "not applicable". */}
      <Figure column="in" className={inAmt ? "font-medium text-positive" : "text-ink-3"}>
        {inAmt ? formatMoney(inAmt) : "—"}
      </Figure>
      <Figure column="out" className={outAmt ? "font-medium" : "text-ink-3"}>
        {outAmt ? formatMoney(outAmt) : "—"}
      </Figure>
    </li>
  );
}

// One amount cell: as wide as its column, with type that shrinks only when the
// figure is wider than that.
function Figure({ column, className, children }) {
  return (
    <span
      className={cn(
        "num shrink-0 text-right text-sm [container-type:inline-size]",
        column === "in" ? "w-[var(--in-width)]" : "w-[var(--out-width)]",
        className
      )}
    >
      <span
        className="block whitespace-nowrap"
        style={fitText("figure", figureUnits(children), `${FIGURE_REM}rem`, { em: FIGURE_EM })}
      >
        {children}
      </span>
    </span>
  );
}
