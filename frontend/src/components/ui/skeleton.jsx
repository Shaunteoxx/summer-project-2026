import { cn } from "@/lib/utils";

/**
 * Placeholder block shown while async content loads. Sized by the caller to
 * reserve the same space the real content will occupy, so layout doesn't jump
 * when data arrives.
 *
 * `animate-pulse` is a CSS animation, so prefers-reduced-motion stills it via
 * the global rule in index.css rather than needing a check here.
 */
export function Skeleton({ className }) {
  return (
    <div
      className={cn("animate-pulse rounded-sm bg-surface-2", className)}
      aria-hidden="true"
    />
  );
}

/**
 * The space a line of text will take, with a skeleton bar in it. `className` is
 * the line's own type and spacing, so its height follows the font and the text
 * size; the zero-width character is what gives it that height.
 */
export function HeldLine({ as: Box = "div", name, className, bar, center, style }) {
  return (
    <Box
      data-line={name}
      className={`${className} flex items-center ${center ? "justify-center" : ""}`}
      style={style}
      aria-hidden="true"
    >
      <span className="w-0">&#8203;</span>
      <Skeleton className={bar} />
    </Box>
  );
}
