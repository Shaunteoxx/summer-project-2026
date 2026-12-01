import { motion } from "framer-motion";

import FieldError from "@/components/FieldError";
import { AccountOptions, AccountSelect } from "@/components/EntryFields";
import { FIELD, FIELD_LABEL } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { dateLabel } from "@/lib/entryDraft";
import { cn } from "@/lib/utils";

/** A click on a computer only focuses the day segment; ask for the calendar. */
const openPicker = (e) => {
  try {
    e.currentTarget.showPicker?.();
  } catch {
    // Refused (a cross-origin frame): the input still takes typing.
  }
};

/**
 * The entry's description, date and account, the three facts that are usually
 * already right. AddTransactionSheet owns the draft; this draws it and reports
 * changes through `onChange`, the sheet's own updateForm, so typing here clears
 * a field's error the same way. `error` and `shake` are the date's, the one
 * field here that can be refused.
 */
export default function EntryDetails({
  type,
  form,
  today,
  latestDay,
  error,
  shake,
  choice,
  pickerOpen,
  setPickerOpen,
  onChange,
}) {
  /**
   * The description's return key just puts the keyboard away.
   *
   * It must not fall through to the browser's implicit submit — the amount
   * isn't filled in yet at this point, so that would only ever bounce the form
   * back with errors. It doesn't jump on to the amount either: that's one
   * button sitting right there, and moving focus for the user is what made
   * this form feel like it was fighting them.
   */
  const handleDescriptionKeyDown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.currentTarget.blur();
  };

  const label = cn("mb-1.5 block", FIELD_LABEL);

  return (
    <div className="space-y-3" data-tour="entry.details">
      <div>
        <label htmlFor="description" className={label}>
          Description <span className="font-normal text-ink-3">· Optional</span>
        </label>
        <Input
          id="description"
          aria-label="Description"
          // Once a category is picked the placeholder becomes the name
          // that will actually be saved, so the fallback is visible
          // rather than a surprise in the ledger.
          placeholder={
            form.category ||
            (type === "income" ? "e.g. Monthly allowance" : "e.g. Lunch")
          }
          value={form.description}
          maxLength={120}
          className={FIELD}
          enterKeyHint="done"
          onKeyDown={handleDescriptionKeyDown}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>
      {/* Side by side when they fit, stacked when they don't — a wrapping
          flex row, not a two-column grid. Neither the date's words nor an
          account's name gets cut to stay in half a row: a long one takes a
          line of its own. */}
      <div className="flex flex-wrap items-start gap-2.5">
        <motion.div animate={shake} className="flex-1 basis-[8rem]">
          <label htmlFor="date" className={cn(label, error && "text-negative")}>
            Date
          </label>
          {/* The words are drawn; the real date input lies over them, unseen,
              so a tap or a keyboard still reaches the native picker. */}
          <div
            className={cn(
              FIELD,
              "relative flex items-center whitespace-nowrap px-3.5 text-[15px] transition-colors duration-base ease-out focus-within:ring-2 focus-within:ring-ring has-[:active]:bg-surface-3",
              error && "border-destructive"
            )}
          >
            <span aria-hidden="true">{dateLabel(form.date, today)}</span>
            <input
              id="date"
              type="date"
              value={form.date}
              // The device's today (or the entry's own later day). The server
              // takes up to a day past its UTC today only so devices ahead of
              // UTC can log theirs. A typed date is checked by readDraft.
              max={latestDay}
              required
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "tx-date-error" : undefined}
              // 16px, or iOS zooms the page as it takes focus.
              className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
              onChange={(e) => onChange({ date: e.target.value })}
              onClick={openPicker}
            />
          </div>
          {error && (
            <FieldError id="tx-date-error">{error}</FieldError>
          )}
        </motion.div>

        {/* The account sits beside the date because it's the same kind of
            thing: a fact about the entry that is almost always already
            right. It reads as its value, and opens the chips when it
            isn't. Hidden entirely for anyone with no accounts, so the
            form is exactly as it was for them. */}
        {choice.available && (
          <div className="min-w-[8rem] max-w-full flex-auto">
            <label htmlFor="account" className={label}>
              Account
            </label>
            <AccountSelect
              id="account"
              type={type}
              choice={choice}
              open={pickerOpen}
              onToggle={() => setPickerOpen((v) => !v)}
              data-tour="entry.account"
            />
          </div>
        )}
      </div>

      {pickerOpen && choice.available && (
        <AccountOptions
          type={type}
          choice={choice}
          value={form.accountId}
          onChange={(id) => onChange({ accountId: id })}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}
