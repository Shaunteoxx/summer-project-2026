import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import AddTransactionSheet from "@/components/AddTransactionSheet";

/**
 * The one add/edit sheet, hosted by the app shell rather than a page (ADR 0045
 * item 3). Any page opens it with `openAdd("expense" | "income")` and stays put:
 * the sheet slides up over whatever is on screen, and after a save the reader
 * is still where they were.
 *
 * Two things reach pages from here:
 *   - `useEntryListener(handlers)`: the page on screen hears every add, edit,
 *     server answer and failure, the way the sheet used to tell its own page.
 *     Transactions uses it for its optimistic rows.
 *   - `useLedgerVersion()`: a number that rises once the server has an entry.
 *     Pages that show figures worked out from the ledger refetch, quietly, when
 *     it changes.
 */
const AddEntryContext = createContext(null);

const noop = () => {};

export function AddEntryProvider({ children }) {
  // "income" | "expense" while adding, null while closed or editing.
  const [formType, setFormType] = useState(null);
  // The row being corrected, or null. The sheet is one sheet: adding or editing.
  const [editing, setEditing] = useState(null);
  // A save that failed after the sheet closed: the draft and the reason.
  const [restore, setRestore] = useState(null);
  const [ledgerVersion, setLedgerVersion] = useState(0);
  const listener = useRef(null);

  const openAdd = useCallback((type = "expense") => {
    setEditing(null);
    setRestore(null);
    setFormType(type === "income" ? "income" : "expense");
  }, []);
  const openEdit = useCallback((row) => {
    setFormType(null);
    setRestore(null);
    setEditing(row);
  }, []);
  const close = useCallback(() => {
    setFormType(null);
    setEditing(null);
    setRestore(null);
  }, []);

  // An older link may still ask for the sheet through router state (a page
  // that hasn't moved over, a bookmark replayed from history). Honour it on
  // whatever page it lands on, then wipe it: router state survives a reload,
  // and leaving it would reopen the sheet on every refresh.
  const { state: navState, pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!navState?.openAdd) return;
    openAdd(navState.openAdd);
    const { openAdd: _consumed, ...rest } = navState;
    navigate(pathname, { replace: true, state: Object.keys(rest).length ? rest : null });
  }, [navState, pathname, navigate, openAdd]);

  const tell = (name, detail) => listener.current?.[name]?.(detail);
  const bump = () => setLedgerVersion((v) => v + 1);

  const value = useMemo(
    () => ({ openAdd, openEdit, ledgerVersion, listener }),
    [openAdd, openEdit, ledgerVersion]
  );

  return (
    <AddEntryContext.Provider value={value}>
      {children}
      <AddTransactionSheet
        type={formType}
        editing={editing}
        restore={restore}
        onClose={close}
        onAdded={(row) => tell("onAdded", row)}
        onUpdated={(row) => {
          tell("onUpdated", row);
          bump();
        }}
        onSaved={(saved) => {
          tell("onSaved", saved);
          bump();
        }}
        onFailed={(failure) => {
          tell("onFailed", failure);
          const { original, retry } = failure;
          if (!retry) return;
          // Reopen on what was typed, wherever the reader is now.
          setRestore(retry);
          if (original) setEditing(original);
          else setFormType(retry.type);
        }}
      />
    </AddEntryContext.Provider>
  );
}

const fallback = { openAdd: noop, openEdit: noop, ledgerVersion: 0, listener: { current: null } };

/** `{ openAdd, openEdit }` — opens the app's add/edit sheet over this page. */
export function useAddEntry() {
  const ctx = useContext(AddEntryContext) ?? fallback;
  return { openAdd: ctx.openAdd, openEdit: ctx.openEdit };
}

/** Rises each time the server confirms an entry added or changed. */
export function useLedgerVersion() {
  return (useContext(AddEntryContext) ?? fallback).ledgerVersion;
}

/**
 * Calls `fn` when the ledger changes after mount — not on the first render,
 * which the page's own load already covers.
 */
export function useOnLedgerChange(fn) {
  const version = useLedgerVersion();
  const latest = useRef(fn);
  latest.current = fn;
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    latest.current();
  }, [version]);
}

/**
 * The page on screen hears the sheet: `{ onAdded, onUpdated, onSaved, onFailed }`.
 * Only one page is mounted at a time, so the latest to subscribe wins.
 */
export function useEntryListener(handlers) {
  const { listener } = useContext(AddEntryContext) ?? fallback;
  const mine = useRef(handlers);
  mine.current = handlers;
  useEffect(() => {
    const proxy = {
      onAdded: (d) => mine.current.onAdded?.(d),
      onUpdated: (d) => mine.current.onUpdated?.(d),
      onSaved: (d) => mine.current.onSaved?.(d),
      onFailed: (d) => mine.current.onFailed?.(d),
    };
    listener.current = proxy;
    return () => {
      if (listener.current === proxy) listener.current = null;
    };
  }, [listener]);
}
