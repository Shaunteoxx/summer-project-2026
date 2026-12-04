/**
 * The brief tint laid over a row that has just landed: a new entry, or one an
 * Undo brought back. `landed` is the page's highlighted row ({ key, n }); `n`
 * changes on every landing, so the same row landing twice tints twice.
 */
export default function LandTint({ landed, rowKey }) {
  if (!landed || landed.key !== rowKey) return null;
  return (
    <span
      key={landed.n}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 animate-row-land bg-ink/[0.07]"
    />
  );
}
