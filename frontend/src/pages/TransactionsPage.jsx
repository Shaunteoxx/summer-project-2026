import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Plus, Receipt, Search } from "lucide-react";

import PageWrapper from "@/components/PageWrapper";
import LoadFailed from "@/components/LoadFailed";
import AccountsCard from "@/components/AccountsCard";
import AddTransactionSheet from "@/components/AddTransactionSheet";
import EmptyState from "@/components/EmptyState";
import TransferSheet from "@/components/TransferSheet";
import AccountFilterSheet from "@/components/AccountFilterSheet";
import LedgerFilters, { FILTERS } from "@/components/LedgerFilters";
import LedgerDays from "@/components/LedgerDays";
import LedgerSkeleton from "@/components/LedgerSkeleton";
import { ledgerView, rowKey } from "@/lib/ledger";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetchTransactions, fetchTransfers } from "@/api/endpoints";
import { emptyThisPeriodLine, formatPeriodLabel } from "@/lib/period";
import { useAuth } from "@/hooks/useAuth";
import { useBudgetPeriod } from "@/hooks/useBudgetPeriod";
import { useAccounts } from "@/hooks/useAccounts";
import { useLedgerDeletes } from "@/hooks/useLedgerDeletes";
import { useTour } from "@/tour/TourProvider";
import { DUR, fadeUp } from "@/animations/variants";
import { failureReason } from "@/lib/failure";

// Let the sheet finish leaving before the page moves under it, so the scroll
// to a new row reads as a second step rather than a lurch behind the sheet.
const AFTER_SHEET_MS = DUR.sheet * 1000 + 40;
// Longer than the row-land animation (0.3s delay + 2.2s). After it the tint is
// dropped, or leaving a filter and coming back would remount it and replay it.
const LANDED_MS = 2800;

export default function TransactionsPage() {
  const { active: accounts, hasAccounts, getAccount } = useAccounts();
  const [transactions, setTransactions] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [loading, setLoading] = useState(true);
  // The load failed. Without this, a full ledger and a failed request both
  // leave `transactions` empty, and the page told someone with months of
  // history that they had never logged anything.
  const [failed, setFailed] = useState(false);
  // Whether they have ever logged an entry, in any period (ADR 0002). Only
  // that makes an empty list a first-entry moment.
  const { user } = useAuth();
  const newUser = user?.newUser !== false;

  // Which kind of entry the sheet is adding: "income" | "expense" | null (closed).
  const [formType, setFormType] = useState(null);
  // The add button lives in the app shell, so it navigates here and asks for
  // the sheet rather than opening it itself — the sheet needs this page's
  // categories, accounts and optimistic-insert handlers.
  //
  // The request is consumed once and then wiped off the history entry. Router
  // state lives in history.state, which survives a reload — leave it there and
  // every refresh of /transactions re-opens the add sheet over the ledger, long
  // after the tap that asked for it.
  const { state: navState, pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!navState?.openAdd) return;
    setFormType(navState.openAdd);
    navigate(pathname, { replace: true, state: null });
  }, [navState, pathname, navigate]);
  // The row the sheet is editing, or null. Mutually exclusive with formType —
  // the sheet is one sheet, and it is either adding or correcting.
  const [editing, setEditing] = useState(null);
  // A save that failed after the sheet closed: the draft and the reason, for
  // the sheet to reopen on. Cleared whenever the sheet closes.
  const [restore, setRestore] = useState(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  // "" is every account; an id narrows to one.
  const [accountFilter, setAccountFilter] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);

  // The row that just arrived — added, edited or undeleted — so it can be
  // highlighted and scrolled to. `n` changes every time, so landing the same
  // row twice replays the highlight.
  const [landed, setLanded] = useState(null);
  const land = (key) => setLanded({ key, n: Date.now() });
  // Bumped whenever the ledger changes in a way the Account Activity
  // row sums over, so it re-fetches instead of showing the old totals.
  const [ledgerVersion, setLedgerVersion] = useState(0);
  const touchedLedger = () => setLedgerVersion((v) => v + 1);

  const now = new Date();
  const budgetPeriod = useBudgetPeriod();
  const current = budgetPeriod.current;
  const unknown = Boolean(budgetPeriod.unknown);

  // The latest `load`, which is defined below the hook it reads.
  const reload = useRef(null);
  // Deleting, with the undo window. See useLedgerDeletes.
  const { handleDelete, handleDeleteTransfer, swipedId, isDeleting } = useLedgerDeletes({
    transactions,
    setTransactions,
    transfers,
    setTransfers,
    land,
    onSettled: touchedLedger,
    // Sent before the page was left and answered now: the totals have moved,
    // and a refused row has to be fetched back.
    onSettledElsewhere: (ok) => {
      touchedLedger();
      if (!ok) reload.current?.();
    },
  });

  // The ledger lists the active budget period. With no period running there's
  // no window to list, so it falls back to the calendar month. A period that
  // isn't known is different: it lists nothing (ADR 0011).
  const load = useCallback(() => {
    setFailed(false);
    if (unknown) {
      setLoading(true);
      return;
    }
    const params = current
      ? { start: current.start, end: current.end }
      : { month: now.getMonth(), year: now.getFullYear() };
    Promise.all([
      fetchTransactions(params),
      // Only meaningful over a date range, and only once accounts exist.
      current && hasAccounts
        ? fetchTransfers({ start: current.start, end: current.end }).catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([txns, moves]) => {
        // An entry or transfer still in its undo window is still on the server.
        setTransactions(txns.filter((t) => !isDeleting(t._id)));
        setTransfers(moves.filter((m) => !isDeleting(m._id)));
      })
      .catch((err) => {
        setFailed(failureReason(err));
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, hasAccounts, unknown]);

  useEffect(() => {
    reload.current = budgetPeriod.loading ? null : load;
  });

  useEffect(() => {
    if (budgetPeriod.loading) return;
    load();
  }, [load, budgetPeriod.loading]);

  // Only show a new row here if it lands inside the window being listed.
  const handleAdded = (created) => {
    const createdYmd = String(created.date).slice(0, 10);
    const inView = current
      ? createdYmd >= current.start && createdYmd <= current.end
      : new Date(created.date).getUTCMonth() === now.getMonth() &&
        new Date(created.date).getUTCFullYear() === now.getFullYear();
    if (inView) {
      setTransactions((prev) => [created, ...prev]);
      land(rowKey(created));
    }
  };

  /**
   * The server has the entry the sheet already put here. Swap in its version
   * — real id, anything it normalised — and let the totals above catch up.
   */
  const handleSaved = ({ key, row }) => {
    setTransactions((prev) =>
      prev.map((t) => (rowKey(t) === key ? { ...row, clientKey: t.clientKey } : t))
    );
    touchedLedger();
  };

  /**
   * The server refused, after the sheet had closed on it. Take the new row
   * back out, or put the row as it was back in, and reopen the sheet on what
   * was typed so nothing has to be entered twice.
   */
  const handleSaveFailed = ({ key, original, retry }) => {
    setTransactions((prev) => {
      if (!original) return prev.filter((t) => rowKey(t) !== key);
      return prev.some((t) => t._id === original._id)
        ? prev.map((t) => (t._id === original._id ? original : t))
        : [original, ...prev];
    });
    if (!retry) return;
    setRestore(retry);
    if (original) setEditing(original);
    else setFormType(retry.type);
  };

  // Show where the entry went. A backdated one lands among older days, maybe
  // well below the fold, and the highlight is no use on a row you can't see.
  // "nearest" leaves the page alone when it's already on screen.
  useEffect(() => {
    if (!landed) return;
    const scroll = setTimeout(() => {
      document
        .querySelector(`[data-entry-key="${landed.key}"]`)
        // Optional: jsdom doesn't implement it.
        ?.scrollIntoView?.({ block: "nearest" });
    }, AFTER_SHEET_MS);
    const done = setTimeout(() => setLanded(null), LANDED_MS);
    return () => {
      clearTimeout(scroll);
      clearTimeout(done);
    };
  }, [landed]);

  /**
   * An edit can move a row out of the window being listed — re-dating a lunch
   * into last month, say. Replacing it in place would leave it on screen under
   * a period it no longer belongs to, so it drops out of the list instead.
   */
  const handleUpdated = (updated) => {
    const ymd = String(updated.date).slice(0, 10);
    const inView = current
      ? ymd >= current.start && ymd <= current.end
      : new Date(updated.date).getUTCMonth() === now.getMonth() &&
        new Date(updated.date).getUTCFullYear() === now.getFullYear();
    setTransactions((prev) =>
      inView
        ? prev.map((t) =>
            t._id === updated._id ? { ...updated, clientKey: t.clientKey } : t
          )
        : prev.filter((t) => t._id !== updated._id)
    );
    if (inView) land(rowKey(updated));
  };

  const { visibleTransactions, visible, days } = ledgerView({
    transactions,
    transfers,
    filter,
    accountFilter,
    query,
    getAccount,
  });

  // Transfers count as entries too: with only transfers logged the ledger still
  // has something to show, and the filters are still worth offering.
  const hasEntries = transactions.length > 0 || transfers.length > 0;
  const selectedAccount = accountFilter ? getAccount(accountFilter) : null;

  // The row the page tour points at: the first you could open right now. A
  // pending one can't be edited until the server has it.
  const tourRow = visible.find((e) => e.kind === "txn" && !e.row.pending)?.row ?? null;
  // Whether the rows are on screen for a tour to point at.
  const listed = !unknown && !loading;
  useTour("transactions", listed && !failed && hasEntries);
  useTour("tip.repeating", listed && visibleTransactions.some((t) => t.recurringId));
  useTour("tip.accounts", listed && hasEntries && hasAccounts && accounts.length > 1);

  return (
    <PageWrapper>
      <motion.div variants={fadeUp} initial="initial" animate="animate">
        {/* Focus falls back here when the last row is deleted from the keyboard. */}
        <h1 className="text-title-lg outline-none" tabIndex={-1} data-ledger-heading="">
          Transactions
        </h1>
        {/* The tail says what's in the window, not what the window is: the
            count once there's something to count, "no entries yet" before
            that. The window itself stays either way — an empty ledger means
            nothing logged *in this period*, and in days mode that could be a
            fortnight, so dropping the dates would make the emptiness read as
            bigger than it is. */}
        <p className="mt-1 text-[13px] text-ink-3">
          {unknown
            ? budgetPeriod.failed
              ? "Budget Period Couldn't Load"
              : "Loading…"
            : current
              ? `${formatPeriodLabel(current, { mode: budgetPeriod.mode })} · this ${budgetPeriod.noun}`
              : "No Budget Period Running"}
          {unknown || loading || failed
            ? ""
            : hasEntries
              ? ` · ${visible.length} ${visible.length === 1 ? "entry" : "entries"}`
              : " · no entries yet"}
        </p>
      </motion.div>

      {/* No Income/Expense buttons here any more. The sheet carries its own
          Expense/Income toggle, so the choice happens where the form is rather
          than before you've seen it — and the + in the dock is a persistent
          target that doesn't scroll away. Moving money between accounts lives
          in Account Activity, next to the accounts it moves between. */}

      <AddTransactionSheet
        type={formType}
        editing={editing}
        restore={restore}
        onClose={() => {
          setFormType(null);
          setEditing(null);
          setRestore(null);
        }}
        onAdded={handleAdded}
        onUpdated={handleUpdated}
        onSaved={handleSaved}
        onFailed={handleSaveFailed}
      />

      <TransferSheet
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        // The new transfer belongs in the ledger and in the account totals
        // straight away, not after the next visit.
        onTransferred={() => {
          load();
          touchedLedger();
        }}
      />

      {!unknown && !loading && hasEntries && (
        <LedgerFilters
          query={query}
          onQuery={setQuery}
          showAccounts={hasAccounts && accounts.length > 1}
          selectedAccount={selectedAccount}
          onPickAccount={() => setAccountPickerOpen(true)}
          filter={filter}
          onFilter={setFilter}
        />
      )}

      {/* Every account listed at once, however many there are. */}
      <AccountFilterSheet
        open={accountPickerOpen}
        onClose={() => setAccountPickerOpen(false)}
        accounts={accounts}
        selectedId={accountFilter}
        onSelect={(id) => {
          setAccountFilter(id);
          setAccountPickerOpen(false);
        }}
      />

      {/* Account activity, as one row under the controls: it summarises the
          whole period, whatever they narrow the list to. */}
      <AccountsCard
        onTransfer={accounts.length > 1 ? () => setTransferOpen(true) : null}
        refreshKey={ledgerVersion}
      />

      {/* List */}
      <div className="mt-4">
        {budgetPeriod.failed ? (
          <LoadFailed
            title="Couldn't Load Your Budget Period"
            reason={budgetPeriod.failed}
            onRetry={budgetPeriod.refresh}
          />
        ) : unknown || loading ? (
          <LedgerSkeleton />
        ) : failed ? (
          <LoadFailed
            title="Couldn't Load Transactions"
            reason={failed}
            onRetry={() => {
              setLoading(true);
              load();
            }}
          />
        ) : !hasEntries && !newUser ? (
          // A returning user whose period has nothing in it yet — the first of
          // a new cycle, say. One line, not the welcome (ADR 0002).
          <p className="px-6 pt-[74px] text-center text-[13.5px] leading-relaxed text-ink-3">
            {emptyThisPeriodLine(budgetPeriod.mode)}
          </p>
        ) : !hasEntries ? (
          // The same shape Home uses for the same situation, rather than a
          // card: a border drawn around an absence gives the emptiest thing on
          // the page the most weight. It also says what to do and offers the
          // button to do it — the old copy pointed "above" at controls that
          // are hidden while the ledger is empty.
          <EmptyState
            icon={Receipt}
            title="Nothing Logged Yet"
            body="Your first entry takes about four taps. Amount, category, done."
            action={
              <Button
                className="mt-[22px] w-auto px-5"
                onClick={() => setFormType("expense")}
              >
                <Plus aria-hidden="true" className="h-[17px] w-[17px]" />
                Add Your First Entry
              </Button>
            }
          />
        ) : visible.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
              <span className="flex h-[52px] w-[52px] items-center justify-center rounded-md bg-surface-2 text-ink-3">
                <Search aria-hidden="true" className="h-6 w-6" />
              </span>
              <p className="text-[13px] leading-relaxed text-ink-3">
                {query ? (
                  <>No transactions match “{query.trim()}”.</>
                ) : (
                  <>
                    No{" "}
                    {FILTERS.find((f) => f.value === filter)?.label.toLowerCase()}{" "}
                    this {budgetPeriod.noun}.
                  </>
                )}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="h-11"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Clear Filters
              </Button>
            </CardContent>
          </Card>
        ) : (
          <LedgerDays
            days={days}
            swipedId={swipedId}
            landed={landed}
            tourRow={tourRow}
            onEdit={setEditing}
            onDelete={handleDelete}
            onDeleteTransfer={handleDeleteTransfer}
          />
        )}
      </div>
    </PageWrapper>
  );
}
