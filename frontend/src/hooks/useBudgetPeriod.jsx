import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { fetchPeriod } from "@/api/endpoints";
import { useAuth } from "@/hooks/useAuth";
import { localToday } from "@/lib/utils";
import { failureReason } from "@/lib/failure";
import { takeEarly } from "@/lib/earlyLoad";

const BudgetPeriodContext = createContext(null);

/**
 * The user's active budget period, shared across the app so every screen
 * agrees on which window it's showing.
 *
 * `status` is one of:
 *   active   — a period covers today (always true in month mode)
 *   lapsed   — days or term mode, the last window has ended
 *   none     — days or term mode, nothing set up yet
 *
 * Until the period has loaded, and after a load that failed, the fields hold
 * month mode so the app isn't blocked, but `unknown` says it is a guess: a
 * screen whose words depend on the mode waits, or says `failed` and offers
 * `refresh`. `noun` is already safe to print: it says "period" while unknown.
 */
export function BudgetPeriodProvider({ children }) {
  const { user } = useAuth();
  const [state, setState] = useState({
    mode: "month",
    status: "active",
    current: null,
    previous: null,
    history: [],
    term: null,
  });
  const [loading, setLoading] = useState(true);
  const [known, setKnown] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setFailed(false);
    try {
      // The app started this request when it started, before the account had
      // answered, if it could (ticket 59).
      setState(await (takeEarly("period") ?? fetchPeriod(localToday())));
      setKnown(true);
    } catch (err) {
      setKnown(false);
      setFailed(failureReason(err));
      // Fall back to month mode rather than blocking the app; the server stays
      // the authority and the next load will correct this.
      setState({
        mode: "month",
        status: "active",
        current: null,
        previous: null,
        history: [],
        term: null,
      });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const value = {
    ...state,
    loading,
    unknown: !known,
    failed,
    // Unknown and still on its way: wait. Once failed, screens stop waiting.
    pending: !known && !failed,
    refresh: load,
    // Convenience for the many "this month" / "this period" strings. Term
    // cycles are calendar months, so they take the reader-familiar word too;
    // only days mode budgets a window that isn't a month. Unknown takes
    // "period" as well, the one word that is true in every mode.
    noun: !known || state.mode === "days" ? "period" : "month",
  };

  return (
    <BudgetPeriodContext.Provider value={value}>{children}</BudgetPeriodContext.Provider>
  );
}

export function useBudgetPeriod() {
  const ctx = useContext(BudgetPeriodContext);
  if (!ctx) throw new Error("useBudgetPeriod must be used within BudgetPeriodProvider");
  return ctx;
}
