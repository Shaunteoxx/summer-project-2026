const MIN_SECONDS = 23;
const MAX_SECONDS = 27;

function checkTotal(placed, total, fps) {
  if (total >= MIN_SECONDS * fps && total <= MAX_SECONDS * fps) return;
  const seconds = (frames) => (frames / fps).toFixed(1);
  const lengths = placed.map((b) => `${b.id} ${seconds(b.endFrame - b.startFrame)} s`).join(', ');
  throw new Error(`total ${seconds(total)} s is outside ${MIN_SECONDS}–${MAX_SECONDS} s (${lengths})`);
}

// With no voice yet, a beat lasts the middle of its bounds. Ticket 04 sizes it
// from the voice line instead.
export function beats({ script }, { fps }) {
  let startFrame = 0;
  const placed = script.beats.map((beat) => {
    const endFrame = startFrame + Math.round(((beat.minSeconds + beat.maxSeconds) / 2) * fps);
    const result = { id: beat.id, shot: beat.shot, caption: beat.caption, startFrame, endFrame };
    startFrame = endFrame;
    return result;
  });
  checkTotal(placed, startFrame, fps);
  return { beats: placed, durationInFrames: startFrame };
}
