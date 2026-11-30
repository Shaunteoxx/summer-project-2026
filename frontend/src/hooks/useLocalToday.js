import { useEffect, useState } from "react";

import { localToday } from "@/lib/utils";

/**
 * The device's day, kept current while something that says "Today" is on
 * screen: it moves at local midnight, and again when the app comes back to the
 * front, since a backgrounded phone doesn't run timers.
 */
export function useLocalToday() {
  const [today, setToday] = useState(localToday);

  useEffect(() => {
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      setToday(localToday());
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(refresh, midnight - now);
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return today;
}
