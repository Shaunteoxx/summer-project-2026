import { Search, Wallet, X } from "lucide-react";

import SegmentPill from "@/components/SegmentPill";

export const FILTERS = [
  { value: "all", label: "All" },
  { value: "expense", label: "Expenses" },
  { value: "income", label: "Income" },
];

/**
 * The ledger's search, account filter button and type filter. The page owns
 * the values and the account sheet; `showAccounts` is whether there are two or
 * more accounts to choose between.
 */
export default function LedgerFilters({
  query,
  onQuery,
  showAccounts,
  selectedAccount,
  onPickAccount,
  filter,
  onFilter,
}) {
  return (
    <>
      {/* One full-width field: the search, with the account filter inside it.
          Type and account are not the same kind of choice — type is three fixed
          options you flick between, accounts are however many you have and get
          picked rarely — so type keeps the always-visible segmented control
          below, and accounts collapse into one button. It lives in the field so
          that an active filter shows on the page, by name. The box is drawn
          here rather than on the input, so the buttons take their own space
          instead of sitting on top of what's typed. */}
      <div
        className="mt-6 flex h-[46px] items-center rounded-md border border-hairline-strong bg-surface transition-colors duration-base ease-out focus-within:border-ink focus-within:ring-1 focus-within:ring-ink"
        data-tour="tx.search"
      >
        <Search aria-hidden="true" className="pointer-events-none ml-3.5 h-4 w-4 shrink-0 text-ink-3" />
        <input
          type="search"
          inputMode="search"
          aria-label="Search transactions"
          placeholder="Search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          // WebKit draws its own clear button inside a search field, a few
          // pixels from the one beside it — two crosses as soon as there's
          // anything to clear. The custom one stays because it's the one that
          // matches the rest of the app and is a real 44px target; the
          // browser's is turned off here. Only here: the friends search has no
          // button of its own, so its native cross is the only way to clear it.
          // text-base is load-bearing on iOS: anything smaller zooms on focus.
          className="h-full min-w-0 flex-1 bg-transparent pl-2.5 pr-1 text-base text-ink placeholder:text-ink-3 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQuery("")}
            aria-label="Clear search"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-ink-3 transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
        {showAccounts && (
          <button
            type="button"
            onClick={onPickAccount}
            data-tour="tx.account-filter"
            aria-label={
              selectedAccount
                ? `Filtering by ${selectedAccount.name}. Change account`
                : "Filter by Account"
            }
            className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-[11px] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              selectedAccount
                ? "bg-ink/[0.07] px-3 text-ink active:bg-ink/[0.12]"
                : "text-ink-3 hover:bg-surface-2 active:bg-surface-3"
            }`}
          >
            {selectedAccount ? (
              <>
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: selectedAccount.color }}
                />
                <span className="max-w-[6.5rem] truncate">{selectedAccount.name}</span>
              </>
            ) : (
              <Wallet aria-hidden="true" className="h-4 w-4 shrink-0" />
            )}
          </button>
        )}
      </div>

      {/* Type filter — three fixed options, so all of them stay on screen. */}
      <div
        role="group"
        aria-label="Filter by type"
        data-tour="tx.types"
        className="relative mt-3 flex gap-0.5 rounded-md bg-surface-2 p-[3px]"
      >
        <SegmentPill
          index={FILTERS.findIndex((f) => f.value === filter)}
          count={FILTERS.length}
        />
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => onFilter(f.value)}
            aria-pressed={filter === f.value}
            // 44px from the pill's own height; the shared highlight just
            // fills whatever the control is.
            className={`relative h-11 flex-1 rounded-[9px] px-3 text-[13px] transition-colors duration-base ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              filter === f.value
                ? "text-foreground"
                : "font-medium text-ink-3 hover:text-ink-2 active:opacity-60"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
    </>
  );
}
