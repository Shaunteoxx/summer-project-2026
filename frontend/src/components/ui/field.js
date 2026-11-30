/**
 * The entry form's one field style (UI review #9): description, date, account,
 * paid back, repeat and the amount all wear it, so anything outlined is
 * something you can fill in.
 */
export const FIELD = "h-12 rounded-md border border-hairline-strong bg-surface text-ink";

/** A field you tap to choose or open something, rather than type in. */
export const FIELD_BUTTON = `${FIELD} flex w-full min-w-0 items-center gap-2.5 px-3.5 text-[15px] transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`;

/** The label above a field. */
export const FIELD_LABEL = "text-meta font-medium text-ink-2";
