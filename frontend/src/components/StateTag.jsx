import { cn } from "@/lib/utils";

/**
 * A row's state as a small tag, "Archived" or "Paused" (ADR 0040): the row
 * keeps full-contrast text and says what it is instead of being dimmed.
 */
export default function StateTag({ children, className }) {
  return (
    <span
      className={cn(
        "rounded-xs bg-surface-2 px-1.5 py-[3px] text-[12px] font-medium text-ink-2",
        className
      )}
    >
      {children}
    </span>
  );
}
