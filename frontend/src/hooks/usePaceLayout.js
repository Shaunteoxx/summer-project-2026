import { useLayoutEffect, useRef, useState } from "react";
import { textWidth } from "@/lib/fit";

/**
 * How Home's pace row lays itself out: what it has room for, measured where the
 * text is drawn, and whether its labels still fit beside each other.
 */
export function usePaceLayout({ loading, showVerdict, paceVerdict, fillPct, elapsedPct, noun }) {
  // The verdict is pinned to the right of the same line the spent label tracks
  // along, so the label needs its width to know where to stop. Measured rather
  // than guessed: "On even pace" and "$1,204.50 past" are nowhere near the same
  // size, and the wider one is the one that would be run into.
  const verdictRef = useRef(null);
  const [verdictWidth, setVerdictWidth] = useState(0);
  // What the pace row has to work with, read where the text is actually drawn:
  // the row's width and the labels' size. Bigger text takes more of the same
  // row, so the labels below ask whether they still fit beside each other.
  const paceRef = useRef(null);
  const [paceRoom, setPaceRoom] = useState({ width: 0, font: 12 });
  useLayoutEffect(() => {
    const row = paceRef.current;
    if (!row) return undefined;
    const labels = [...row.querySelectorAll("[data-pace-label]")];
    const read = () => {
      const width = row.clientWidth;
      const font = parseFloat(getComputedStyle(labels[0] ?? row).fontSize) || 12;
      setPaceRoom((prev) => (prev.width === width && prev.font === font ? prev : { width, font }));
    };
    read();
    if (typeof ResizeObserver !== "function") return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(row);
    labels.forEach((label) => watch.observe(label));
    return () => watch.disconnect();
  }, [loading, showVerdict, paceVerdict, fillPct, elapsedPct]);
  useLayoutEffect(() => {
    setVerdictWidth(verdictRef.current?.offsetWidth ?? 0);
  }, [paceVerdict, showVerdict, paceRoom.font]);
  // The spent label and the verdict share a line only while both fit on it.
  // Otherwise the verdict drops under the bar's label, at the right.
  const spentText = `${Math.round(fillPct)}% spent`;
  const verdictCrowded =
    showVerdict &&
    paceRoom.width > 0 &&
    textWidth(spentText, paceRoom.font) + textWidth(paceVerdict, paceRoom.font) + 40 > paceRoom.width;
  // A caption wider than the bar can't ride its point: it takes the whole line.
  const elapsedText = `${Math.round(elapsedPct)}% of the ${noun} passed`;
  const elapsedWide = paceRoom.width > 0 && textWidth(elapsedText, paceRoom.font) > paceRoom.width;

  return { paceRef, verdictRef, verdictWidth, spentText, verdictCrowded, elapsedText, elapsedWide };
}
