// The moments saved as stills after each render, to check the video at a glance.

// Long enough for the badge's burst, the "+$" and the zoomed line to settle.
const SETTLE = 20;

export function reviewFrames({ beats, zooms, countUp, cues }) {
  const beat = (shot) => beats.find((b) => b.shot === shot);
  const zoom = zooms.find((z) => z.target === 'remainingLine');
  const badge = cues.find((c) => c.type === 'impact');
  const last = (b) => b && b.endFrame - 1;
  // A moment after `frame` that is still in the beat it belongs to.
  const after = (frame, b) => b && Math.min(frame + SETTLE, last(b));
  const inBeat = (frame) => beats.find((b) => frame >= b.startFrame && frame < b.endFrame);

  const hook = beat('hook');
  const moments = {
    '01-hook': hook && Math.floor((hook.startFrame + hook.endFrame) / 2),
    '02-today-zoom': zoom && after(zoom.endFrame, inBeat(zoom.startFrame)),
    '03-after-kopi': last(beat('log-kopi')),
    '04-gain': countUp ? after(countUp.gainFrame, countUp) : undefined,
    '05-bronze': badge && after(badge.frame, inBeat(badge.frame)),
    '06-end-card': last(beat('end-card')),
  };
  return Object.entries(moments).map(([name, frame]) => {
    if (frame === undefined) throw new Error(`the video has no frame for the review still ${name}`);
    return { name, frame };
  });
}
