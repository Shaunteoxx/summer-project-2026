import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

import AmountCalculator from "@/components/AmountCalculator";
import BottomSheet from "@/components/BottomSheet";
import FieldError from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addTransfer } from "@/api/endpoints";
import { useAccounts } from "@/hooks/useAccounts";
import { useToast } from "@/hooks/useToast";
import { useDemoGuard } from "@/hooks/useDemoGuard";
import { useCoarsePointer } from "@/hooks/useCoarsePointer";
import { useTextScale } from "@/hooks/useTextScale";
import { cn, formatMoney, groupThousands, localToday } from "@/lib/utils";
import { figureUnits, fitText } from "@/lib/fit";

/**
 * Move money between two of the user's own accounts.
 *
 * A transfer is not income or spending, so it never touches the budget, the
 * streak or the savings rate — it only changes which account this period's
 * money is sitting in. Kept as its own sheet rather than a third mode of the
 * add-entry form, because it shares almost nothing with it: no category, no
 * description, and two account fields instead of one.
 */
export default function TransferSheet({ open, onClose, onTransferred }) {
  const { active: accounts } = useAccounts();
  const toast = useToast();
  const guard = useDemoGuard();
  const touchFirst = useCoarsePointer();

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(localToday);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFrom(accounts[0]?.id ?? "");
    setTo(accounts[1]?.id ?? "");
    setAmount("");
    setDate(localToday());
    setError("");
    setCalcOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const amountNumber = Number(amount);
  // Thousands grouped, as on the entry sheet (ADR 0010). Display only.
  const amountDisplay =
    amount !== "" && Number.isFinite(amountNumber)
      ? groupThousands(amountNumber.toFixed(2))
      : "";
  const amountShown = amountDisplay || "0.00";

  /** Choosing the same account on both sides swaps them rather than refusing. */
  const pickFrom = (id) => {
    if (id === to) setTo(from);
    setFrom(id);
    setError("");
  };
  const pickTo = (id) => {
    if (id === from) setFrom(to);
    setTo(id);
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!from || !to) return setError("Pick both accounts.");
    if (from === to) return setError("Pick two different accounts.");
    if (!Number.isFinite(amountNumber) || amountNumber <= 0) {
      return setError("Enter an amount greater than $0.");
    }
    if (guard()) return;

    setSaving(true);
    try {
      await addTransfer({ from, to, amount: amountNumber, date });
      const fromName = accounts.find((a) => a.id === from)?.name;
      const toName = accounts.find((a) => a.id === to)?.name;
      onTransferred?.();
      onClose();
      toast.success(`Moved ${formatMoney(amountNumber)} · ${fromName} → ${toName}`);
    } catch (err) {
      // A write limit (429, ADR 0044) is about the account, not a field: a
      // toast says it and the sheet stays as typed.
      if (err?.response?.status === 429 && err.response.data?.message) {
        toast.error(err.response.data.message);
      } else {
        setError(err?.response?.data?.message || "Couldn't make that transfer.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={calcOpen ? () => setCalcOpen(false) : onClose}
      closeLabel={calcOpen ? "Back to form" : "Close dialog"}
      title={calcOpen ? "Amount" : "Move Money"}
    >
      {calcOpen ? (
        <AmountCalculator
          initialValue={amount}
          tone="success"
          onApply={(value) => {
            setAmount(String(value));
            setCalcOpen(false);
          }}
        />
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <AccountRow label="From" value={from} onChange={pickFrom} accounts={accounts} />

          <div className="flex justify-center text-ink-3">
            <ArrowRight aria-hidden="true" className="h-4 w-4 rotate-90" />
          </div>

          <AccountRow label="To" value={to} onChange={pickTo} accounts={accounts} />

          {/* Half each, until the amount can't fit its half: then it and the
              date take a line each. */}
          <div className="flex flex-wrap items-start gap-3">
            {touchFirst ? (
              <AmountButton
                shown={amountShown}
                value={amountDisplay}
                onOpen={() => setCalcOpen(true)}
              />
            ) : (
              <div className={cn("space-y-2", HALF)}>
                <Label htmlFor="transfer-amount">Amount</Label>
                <Input
                  id="transfer-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setError("");
                  }}
                />
              </div>
            )}
            <div className={cn("space-y-2", HALF)}>
              <Label htmlFor="transfer-date">Date</Label>
              <Input
                id="transfer-date"
                type="date"
                value={date}
                max={localToday()}
                onChange={(e) => {
                  setDate(e.target.value);
                  setError("");
                }}
              />
            </div>
          </div>

          {error && <FieldError id="transfer-error">{error}</FieldError>}

          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? "Moving…" : "Move Money"}
          </Button>
        </form>
      )}
    </BottomSheet>
  );
}

/** Half of the amount-and-date row, less half its 12px gap. */
const HALF = "min-w-0 grow basis-[calc(50%_-_6px)]";

// A figure's width in ems in the field's font (0.62 measured, a little over for safety)
// (fitText's own default is the narrower display face).
const AMOUNT_EM = 0.63;

/**
 * The amount as a button that opens the keypad. It is 16px while that fits and
 * steps down to 12px, at whatever size the text is drawn; when even 12px won't
 * fit half the row, the column asks for more and the date moves below
 * (ADR 0035).
 */
function AmountButton({ shown, value, onOpen }) {
  const probe = useRef(null);
  const scale = useTextScale(probe);
  const units = figureUnits(shown) * scale;
  // The figure at the 12px floor, plus the button's padding and border.
  const room = Math.ceil(units * AMOUNT_EM * 12) + 26;

  return (
    <div
      className="min-w-0 grow basis-[max(calc(50%_-_6px),var(--amount-room))] space-y-2"
      style={{ "--amount-room": `${room}px` }}
    >
      {/* What useTextScale reads. Out of flow, so it takes no room. */}
      <span ref={probe} aria-hidden="true" className="invisible absolute text-[16px]" />
      <Label htmlFor="transfer-amount">Amount</Label>
      <button
        type="button"
        id="transfer-amount"
        onClick={onOpen}
        aria-label={
          value
            ? `Amount, ${value} dollars. Opens calculator.`
            : "Amount, not set. Opens calculator."
        }
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-hairline-strong bg-surface px-3 py-2 text-base transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {/* A size container, so the largest amount shrinks to this button
            instead of being cut off. */}
        <span className="min-w-0 flex-1 text-left [container-type:inline-size]">
          <span
            style={fitText("amount", units, "16px", { min: "12px", em: AMOUNT_EM })}
            className={cn("block whitespace-nowrap tabular-nums", !value && "text-ink-3")}
          >
            {shown}
          </span>
        </span>
      </button>
    </div>
  );
}

function AccountRow({ label, value, onChange, accounts }) {
  return (
    <div className="space-y-2">
      <Label id={`transfer-${label.toLowerCase()}-label`}>{label}</Label>
      <div
        role="group"
        aria-labelledby={`transfer-${label.toLowerCase()}-label`}
        className="flex flex-wrap gap-2"
      >
        {accounts.map((a) => {
          const selected = value === a.id;
          return (
            <button
              type="button"
              key={a.id}
              onClick={() => onChange(a.id)}
              aria-pressed={selected}
              className={`flex min-h-11 max-w-full items-center gap-2 rounded-[22px] border px-3 py-1.5 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                selected
                  ? "border-transparent"
                  : "border-hairline-strong text-ink-2 hover:bg-surface-2 active:bg-surface-3"
              }`}
              style={
                selected
                  ? { backgroundColor: `${a.color}22`, borderColor: a.color }
                  : undefined
              }
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: a.color }}
              />
              <span className="min-w-0 line-clamp-2 break-words">{a.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
