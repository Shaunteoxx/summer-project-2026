import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Delete } from "lucide-react";

import { Button } from "@/components/ui/button";
import { haptic } from "@/lib/haptics";
import { cn, formatMoney } from "@/lib/utils";
import { CONTAINER, fitBesideCss, fitText, LABEL_EM } from "@/lib/fit";
import { useTextScale } from "@/hooks/useTextScale";
import {
  applyKey,
  evaluate,
  formatExpression,
  isOperator,
  roundMoney,
  stateFromValue,
} from "@/lib/calc";

/** Matches the ceiling the transaction form validates against. */
const MAX_AMOUNT = 1e9;

/**
 * The sign carries the transaction type; the colour barely does. Income is
 * green because green means money arriving, but an expense is INK, not red —
 * spending is the normal case in a spending tracker, and red has to still mean
 * "over budget" when it turns up somewhere that matters.
 *
 * The tinted card, the border and the blurred glow are all gone with it. The
 * panel used to be a red-tinted display in a red border above a red confirm
 * button, which made entering a $4 coffee look like an error report.
 */
const TONES = {
  success: { sign: "+", text: "text-positive" },
  destructive: { sign: "−", text: "text-ink" },
};

/**
 * Keys are hueless and sit on the surface ramp: digits on surface-2, operators
 * (`=` among them) one step up on surface-3. The one solid control on the
 * keypad is the Use button under it.
 */
const KEY_TONES = {
  digit: "bg-surface-2 text-ink hover:bg-surface-3 active:bg-hairline-strong",
  operator: "bg-surface-3 text-ink hover:bg-hairline-strong active:bg-hairline-strong",
  // Legible rather than loud: clearing is secondary, but not a whisper.
  utility: "bg-surface-2 text-ink-2 hover:bg-surface-3 active:bg-hairline-strong",
};

// 4 columns × 5 rows. Spans are chosen so every row fills exactly 4 columns.
const KEYS = [
  { key: "clear", label: "C", tone: "utility", span: 2, ariaLabel: "Clear" },
  { key: "backspace", icon: Delete, tone: "utility", ariaLabel: "Backspace" },
  { key: "÷", tone: "operator", ariaLabel: "Divide" },
  { key: "7" },
  { key: "8" },
  { key: "9" },
  { key: "×", tone: "operator", ariaLabel: "Multiply" },
  { key: "4" },
  { key: "5" },
  { key: "6" },
  { key: "−", tone: "operator", ariaLabel: "Minus" },
  { key: "1" },
  { key: "2" },
  { key: "3" },
  { key: "+", tone: "operator", ariaLabel: "Plus" },
  { key: "0", span: 2 },
  { key: ".", ariaLabel: "Decimal point" },
  { key: "=", tone: "operator", ariaLabel: "Equals" },
];

/**
 * Hardware-keyboard equivalents, for anyone using this on a desktop. No comma:
 * amounts show it as a thousands separator, so a typed one is ignored (ADR 0010).
 */
const PHYSICAL_KEYS = {
  "*": "×",
  x: "×",
  X: "×",
  "/": "÷",
  "-": "−",
  "+": "+",
  "=": "=",
  ".": ".",
};

/** The result's type size when it fits; it steps down as the figure grows. */
function resultSize(text) {
  if (text.length > 14) return 26;
  if (text.length > 11) return 32;
  return 40;
}

/**
 * Keypad for working out a transaction amount in place — splitting a bill,
 * summing receipt lines — without leaving the add-entry sheet.
 *
 * Purely local: it hands a finished number back through onApply and never
 * touches the budget period, so it behaves identically in month and days mode.
 */
export default function AmountCalculator({ initialValue, tone, onApply }) {
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState(() => stateFromValue(initialValue));
  const panelRef = useRef(null);
  const expressionRef = useRef(null);
  const probe = useRef(null);
  const scale = useTextScale(probe);

  const palette = TONES[tone] ?? TONES.destructive;
  const { value, error } = evaluate(state.tokens);
  const rounded = value === null ? null : roundMoney(value);
  const expression = formatExpression(state.tokens);
  // A usable amount is shown the way the ledger shows it: signed by type. A
  // negative running total is a mistake in progress, so it keeps its own minus
  // rather than being dressed up as income or an expense.
  const resultText =
    rounded !== null && rounded > 0
      ? `${palette.sign}${formatMoney(rounded)}`
      : formatMoney(rounded ?? 0);

  // Why the amount can't be used yet, if it can't. Wording matches the
  // messages the transaction form itself shows, so the two never disagree.
  //
  // A lone "0" is someone part-way through typing "0.50", not a mistake — the
  // disabled Use button says enough. Only a real calculation landing on zero
  // or less gets called out.
  const isPartialZero = rounded !== null && rounded <= 0 && state.tokens.length < 2;
  let blockedReason = error;
  if (blockedReason === null && rounded !== null) {
    if (rounded > MAX_AMOUNT) blockedReason = "Keep it under $1,000,000,000.";
    else if (rounded <= 0 && !isPartialZero) {
      blockedReason = "Enter an amount greater than $0.";
    }
  }
  // "8 +" shows its 8 live, but the sum isn't finished until its next figure.
  const unfinished = isOperator(state.tokens[state.tokens.length - 1]);
  const canApply =
    !unfinished && rounded !== null && blockedReason === null && !isPartialZero && rounded > 0;
  const applyLabel = canApply ? `Use ${formatMoney(rounded)}` : "Use Amount";

  // The sheet was already open when this mounted, so its focus effect has
  // been and gone — take focus here or the hardware keyboard has no target.
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  // Keep the newest input visible when the expression outgrows its line.
  useEffect(() => {
    const el = expressionRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [expression]);

  const press = (key) => setState((current) => applyKey(current, key));

  const handleApply = () => {
    if (canApply) onApply(rounded);
  };

  const handleKeyDown = (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === "Enter") {
      // A focused keypad button activates itself on Enter; don't also apply.
      if (event.target.tagName === "BUTTON") return;
      event.preventDefault();
      handleApply();
      return;
    }
    // Escape is handled by the sheet, which steps back to the form.
    if (event.key === "Escape") return;

    if (event.key === "Backspace") {
      event.preventDefault();
      press("backspace");
      return;
    }
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      press(event.key);
      return;
    }
    const mapped = PHYSICAL_KEYS[event.key];
    if (mapped) {
      event.preventDefault();
      press(mapped);
    }
  };

  return (
    <motion.div
      ref={panelRef}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-4 outline-none"
    >
      {/* Display. Bare on the sheet's surface: the keys below carry the only
          fills in the panel, so a background here would flatten them. The
          result leads, and the sum that makes it sits under it. */}
      <div className="pb-1">
        {/* A size container, so the figure steps down to fit its line at
            whatever size the text is drawn, never broken inside the number
            (ADR 0035). Only a sum far over the cap, which can't be used, is
            too long for 12px and wraps rather than run off the sheet. */}
        <div style={CONTAINER}>
          <div
            role="status"
            aria-live="polite"
            style={{
              fontSize: fitBesideCss(resultText, {
                max: resultSize(resultText),
                reserve: 0,
                scale,
              }),
            }}
            className={cn(
              "num-display break-words text-right",
              rounded === null || isPartialZero
                ? "text-ink-3"
                : blockedReason !== null || rounded < 0
                  ? "text-negative"
                  : palette.text
            )}
          >
            {resultText}
          </div>
        </div>
        <div
          ref={expressionRef}
          aria-hidden="true"
          className="min-h-[1.25rem] overflow-x-auto whitespace-nowrap text-right text-meta text-ink-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {expression || " "}
        </div>
        {/* What useTextScale reads. Out of flow, so it takes no room. Last,
            so the expression line stays the panel's first hidden element. */}
        <span ref={probe} aria-hidden="true" className="invisible absolute text-[16px]" />
      </div>

      {blockedReason !== null && (
        <p role="alert" className="text-[13px] font-medium text-negative">
          {blockedReason}
        </p>
      )}

      {/* Keypad */}
      <div className="grid grid-cols-4 gap-1.5">
        {KEYS.map(({ key, label, icon: Icon, tone: keyTone = "digit", span, ariaLabel }) => (
          <motion.button
            key={key}
            type="button"
            onClick={() => {
              // Taps only: a hardware keyboard has keys you can feel already.
              haptic();
              press(key);
            }}
            aria-label={ariaLabel}
            whileTap={reduceMotion ? undefined : { scale: 0.94 }}
            transition={{ type: "spring", stiffness: 400, damping: 17 }}
            className={cn(
              "flex h-12 cursor-pointer touch-manipulation select-none items-center justify-center rounded-sm text-[19px] font-medium transition-colors duration-micro ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
              KEY_TONES[keyTone],
              span === 2 && "col-span-2"
            )}
          >
            {Icon ? <Icon aria-hidden="true" className="h-5 w-5" /> : (label ?? key)}
          </motion.button>
        ))}
      </div>

      {/* Ink, not the transaction's colour: a red "Use $4.50" made logging
          an ordinary expense look like a destructive action. The sheet's close
          button is the way back without it. */}
      <Button type="button" onClick={handleApply} disabled={!canApply}
        className="h-12 w-full disabled:bg-surface-3 disabled:text-ink-3 disabled:opacity-100"
      >
        {/* A size container, so the largest amounts shrink to the button
            rather than widening it off a 320px screen. It reaches into the
            padding to keep the type as large as it can. */}
        <span className="-mx-3 min-w-0 flex-1 [container-type:inline-size]">
          <span
            className="block"
            style={fitText("label", applyLabel.length * scale, "15px", { em: LABEL_EM })}
          >
            {applyLabel}
          </span>
        </span>
      </Button>
    </motion.div>
  );
}
