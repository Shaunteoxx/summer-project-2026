import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, XCircle, Info, X } from "lucide-react";

// Green still means money kept and red still means something went wrong; an
// informational toast takes ink rather than a third status colour. Warning is
// for something that worked but wants your attention — an entry saved that
// took today over its budget.
const VARIANTS = {
  success: { icon: CheckCircle2, accent: "text-positive" },
  warning: { icon: AlertTriangle, accent: "text-warning" },
  error: { icon: XCircle, accent: "text-negative" },
  info: { icon: Info, accent: "text-ink-2" },
};

// Swipe far enough, or flick fast enough, and the toast is dismissed.
const SWIPE_OFFSET = 80; // px
const SWIPE_VELOCITY = 500; // px/s

/**
 * Chrome is sized in px, like the message: the text is px and stays put when
 * the root text size grows, so rem chrome would double around it and leave the
 * message a sliver of the toast.
 *
 * Renders the toast stack bottom-center, sitting just above the dock
 * (the standard mobile snackbar position). Newest toast appears at the bottom.
 */
export default function ToastViewport({ toasts, onDismiss, onHold }) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
      style={{ bottom: "calc(var(--dock-top) + 10px)" }}
      data-toast-viewport=""
    >
      <div className="w-full max-w-app space-y-2">
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const { icon: Icon, accent } = VARIANTS[t.variant] ?? VARIANTS.info;
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 24, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.96 }}
                transition={{ type: "spring", stiffness: 400, damping: 30 }}
                drag
                dragElastic={0.5}
                dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                whileDrag={{ cursor: "grabbing" }}
                onDragEnd={(_e, info) => {
                  const { offset, velocity } = info;
                  const swipedSideways =
                    Math.abs(offset.x) > SWIPE_OFFSET ||
                    Math.abs(velocity.x) > SWIPE_VELOCITY;
                  const swipedDown =
                    offset.y > SWIPE_OFFSET || velocity.y > SWIPE_VELOCITY;
                  if (swipedSideways || swipedDown) onDismiss(t.id);
                }}
                className="surface-blur pointer-events-auto flex touch-none items-center gap-[12px] rounded-lg border border-hairline p-[14px] shadow-float"
                role="status"
                data-toast-id={t.id}
                // The clock stops while the pointer is over the toast or focus
                // is anywhere inside it.
                onPointerEnter={() => onHold?.(t.id, "pointer", true)}
                onPointerLeave={() => onHold?.(t.id, "pointer", false)}
                onFocus={() => onHold?.(t.id, "focus", true)}
                onBlur={(e) => {
                  // Moving between the toast's own buttons isn't leaving it.
                  if (e.currentTarget.contains(e.relatedTarget)) return;
                  onHold?.(t.id, "focus", false);
                }}
              >
                <Icon aria-hidden="true" className={`h-[20px] w-[20px] shrink-0 ${accent}`} />
                <p className="flex-1 text-[13px] font-medium leading-snug text-ink">
                  {t.message}
                </p>
                {t.action ? (
                  <button
                    onClick={(e) => {
                      // A keyboard press has detail 0, a pointer's 1 or more:
                      // only the first needs focus put somewhere afterwards.
                      t.action.onClick({ keyboard: e.detail === 0 });
                      onDismiss(t.id);
                    }}
                    className="-my-[12px] min-h-[44px] min-w-[44px] shrink-0 rounded-sm px-[10px] text-[13px] font-semibold text-ink transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {t.action.label}
                  </button>
                ) : (
                  <button
                    onClick={() => onDismiss(t.id)}
                    aria-label="Dismiss notification"
                    className="-my-[12px] -mr-[10px] flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-sm text-ink-3 transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X aria-hidden="true" className="h-[16px] w-[16px]" />
                  </button>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
