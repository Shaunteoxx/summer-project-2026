// For each output frame at a constant rate, the index of the capture that was
// on screen then: the last one at or before the frame's time. A browser only
// sends a frame when the picture changes, so a still screen is one long hold.
export function retime(timestamps, { start, frames, fps }) {
  if (!(timestamps[0] <= start)) throw new Error('the clip starts before the first capture');
  let index = 0;
  return Array.from({ length: frames }, (_, frame) => {
    const time = start + frame / fps + 1e-6;
    while (timestamps[index + 1] <= time) index += 1;
    return index;
  });
}

// A page box in CSS pixels, as the whole clip pixels that cover it.
export function toClipBox({ x, y, width, height }, scale) {
  const left = Math.floor(x * scale);
  const top = Math.floor(y * scale);
  return {
    x: left,
    y: top,
    width: Math.ceil((x + width) * scale) - left,
    height: Math.ceil((y + height) * scale) - top,
  };
}
