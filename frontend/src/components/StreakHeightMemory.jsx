import { useLayoutEffect, useRef } from "react";
import { rememberStreakHeight } from "@/lib/streakHeight";

/** Around a drawn streak card: notes its height each time it changes. */
export default function StreakHeightMemory({ children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const box = ref.current;
    rememberStreakHeight(box);
    if (typeof ResizeObserver !== "function") return undefined;
    const watch = new ResizeObserver(() => rememberStreakHeight(box));
    watch.observe(box);
    return () => watch.disconnect();
  });
  return <div ref={ref}>{children}</div>;
}
