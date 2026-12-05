// Each part's size and place, shared by the card and the space held for it, so
// Recent doesn't move when the card draws (ticket 94).
export const CARD_PART = {
  header: "flex flex-wrap items-start justify-between gap-x-3 gap-y-1",
  identity: "flex min-w-0 items-center gap-3",
  best: "ml-auto max-w-full text-meta",
  badge: "h-[50px] w-[50px] shrink-0",
  count: "num text-[27px] leading-none",
  caption: "mt-1 text-[13px]",
  today: "mb-2 text-[13px]",
  meter: "h-1.5",
  remaining: "mt-1.5 text-[12px]",
  cell: "h-9",
  weekday: "text-overline",
  restores: "mt-3 border-t border-hairline pt-3",
  restoresLeft: "text-[13px]",
  restoreRow: "h-11",
};
