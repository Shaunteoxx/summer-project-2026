import { useEffect, useRef, useState } from "react";
import { Plus, Archive, ArchiveRestore } from "lucide-react";

import BottomSheet from "@/components/BottomSheet";
import ConfirmRemove from "@/components/ConfirmRemove";
import FieldError from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAccounts } from "@/hooks/useAccounts";
import { useToast } from "@/hooks/useToast";
import { useDemoGuard } from "@/hooks/useDemoGuard";
import { CUSTOM_COLOR_OPTIONS } from "@/lib/categories";

/**
 * Manage the accounts money is tagged against.
 *
 * Accounts with history can only be archived, never deleted — removing one
 * would leave its transactions pointing at nothing, quietly dropping them out
 * of the per-account totals while they still counted towards the budget. The
 * server enforces that; this offers archive first so it rarely comes up.
 */
export default function AccountsSheet({ open, onClose }) {
  const { accounts, addAccount, updateAccount, removeAccount } = useAccounts();
  const toast = useToast();
  const guard = useDemoGuard();

  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState(CUSTOM_COLOR_OPTIONS[0]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // Id of the account awaiting an inline "really delete?" confirmation.
  const [confirmId, setConfirmId] = useState(null);

  // Adding swaps the "Add an Account" button for the form (and Cancel swaps it
  // back), so focus follows: the form's name field takes it via autoFocus, and
  // returning puts it back on the button that opened the form.
  const addButtonRef = useRef(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    const returned = wasAdding.current && !adding;
    wasAdding.current = adding;
    if (returned && document.activeElement === document.body) {
      addButtonRef.current?.focus({ preventScroll: true });
    }
  }, [adding]);

  const reset = () => {
    setAdding(false);
    setName("");
    setColor(CUSTOM_COLOR_OPTIONS[0]);
    setError("");
  };

  const handleAdd = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setError("Give the account a name.");
    if (guard()) return;
    setSaving(true);
    try {
      await addAccount({ name: trimmed, color });
      reset();
      toast.success(`Added ${trimmed}`);
    } catch (err) {
      setError(err?.response?.data?.message || "Couldn't add that account.");
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (account) => {
    if (guard()) return;
    try {
      await updateAccount(account.id, { archived: !account.archived });
      toast.info(
        account.archived ? `${account.name} is back` : `Archived ${account.name}`
      );
    } catch (err) {
      toast.error(err?.response?.data?.message || "Couldn't update that account. Please try again.");
    }
  };

  const handleDelete = async (account) => {
    if (guard()) return;
    try {
      await removeAccount(account.id);
      setConfirmId(null);
      toast.info(`Removed ${account.name}`);
    } catch (err) {
      setConfirmId(null);
      // The server refuses once an account has history; say so rather than
      // failing silently, and point at the archive button right beside it.
      toast.error(
        err?.response?.data?.message || "Couldn't remove that account. Please try again."
      );
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Bank Accounts">
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-ink-3">
          Tag entries with the account they used. Your budget still covers
          everything together.
        </p>

        {accounts.length > 0 && (
          <ul className="space-y-1.5">
            {accounts.map((a) => (
              <li
                key={a.id}
                // Archived is a tag, not a dimmer row: dimming took the name
                // below 4.5:1 (ADR 0040).
                className="flex items-center justify-between gap-2 rounded-lg border border-hairline p-2.5"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-3 w-3 shrink-0 rounded-[4px]"
                    style={{ background: a.color }}
                  />
                  <span className="min-w-0 line-clamp-2 break-words text-sm font-medium">{a.name}</span>
                  {a.archived && (
                    <span className="shrink-0 rounded-xs bg-surface-2 px-1.5 py-[3px] text-[12px] font-medium text-ink-2">
                      Archived
                    </span>
                  )}
                </span>

                <span className="flex shrink-0 items-center gap-1">
                  {/* Archiving steps aside while a delete is being confirmed,
                      so the row holds one decision at a time. */}
                  {confirmId !== a.id && (
                    <button
                      type="button"
                      onClick={() => handleArchive(a)}
                      aria-label={
                        a.archived ? `Restore ${a.name}` : `Archive ${a.name}`
                      }
                      className="-my-1 flex h-11 w-11 items-center justify-center rounded-sm text-ink-3 transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {a.archived ? (
                        <ArchiveRestore aria-hidden="true" className="h-4 w-4" />
                      ) : (
                        <Archive aria-hidden="true" className="h-4 w-4" />
                      )}
                    </button>
                  )}
                  <ConfirmRemove
                    name={a.name}
                    armed={confirmId === a.id}
                    onArm={() => setConfirmId(a.id)}
                    onConfirm={() => handleDelete(a)}
                    onCancel={() => setConfirmId(null)}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}

        {adding ? (
          <div className="space-y-3 rounded-lg border border-hairline bg-surface-2 p-3">
            <div className="space-y-2">
              <Label htmlFor="account-name">Account Name</Label>
              <Input
                id="account-name"
                placeholder="e.g. Trust"
                value={name}
                maxLength={24}
                autoFocus
                aria-invalid={Boolean(error)}
                onChange={(e) => {
                  setName(e.target.value);
                  setError("");
                }}
              />
              {error && <FieldError id="account-error">{error}</FieldError>}
            </div>
            <div className="flex flex-wrap gap-3">
              {CUSTOM_COLOR_OPTIONS.map((col) => (
                <button
                  type="button"
                  key={col}
                  onClick={() => setColor(col)}
                  aria-label={`Colour ${col}`}
                  aria-pressed={color === col}
                  // The after: box carries the tap out to 44px; the swatch stays 32.
                  className={`relative h-8 w-8 rounded-sm border-2 transition after:absolute after:-inset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
                    color === col ? "border-foreground" : "border-transparent"
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                onClick={handleAdd}
                disabled={!name.trim() || saving}
                className="flex-1"
              >
                {saving ? "Adding…" : "Add Account"}
              </Button>
              <Button type="button" variant="outline" onClick={reset}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            ref={addButtonRef}
            type="button"
            variant="outline"
            onClick={() => setAdding(true)}
            className="w-full gap-1.5"
          >
            <Plus aria-hidden="true" className="h-4 w-4" /> Add an Account
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
