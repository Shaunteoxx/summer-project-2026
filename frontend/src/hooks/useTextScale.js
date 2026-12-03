import { useLayoutEffect, useState } from "react";

/** The size the type scale calls 1: the base size the layout was drawn at. */
const BASE = 16;

/**
 * How much bigger than normal the text around `ref`'s element is drawn: 1 at
 * the normal size, 2 at twice it. Read from the element's own computed size
 * (give it an explicit `text-[16px]`), and read again whenever its box changes,
 * which a change of text size does. Pass a `remountKey` that changes whenever
 * the element is replaced by another (a tab swap, a load finishing), so the
 * hook looks at the new one.
 *
 * A layout that chooses its columns from how long a figure is can multiply the
 * figure's length by this, because the same digits take twice the room at twice
 * the size.
 */
export function useTextScale(ref, remountKey = null) {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => {
      const px = parseFloat(getComputedStyle(el).fontSize);
      setScale(px > 0 ? px / BASE : 1);
    };
    read();
    if (typeof ResizeObserver !== "function") return undefined;
    // A change of text size doesn't always change the element's own box (a
    // chart in a fixed-height frame, a grid of fixed width), so a probe one em
    // wide goes inside it: its width is the text size, and watching it says when
    // that changes.
    const probe = document.createElement("span");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:absolute;width:1em;height:0;visibility:hidden;pointer-events:none";
    el.appendChild(probe);
    const watch = new ResizeObserver(read);
    watch.observe(el);
    watch.observe(probe);
    return () => {
      watch.disconnect();
      probe.remove();
    };
  }, [ref, remountKey]);
  return scale;
}
