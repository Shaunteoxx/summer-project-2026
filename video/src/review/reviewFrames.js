import { APP_SHOTS } from '../timeline/pieces/shots.js';

// The moments saved as stills after each render, to check the video at a glance.

// Long enough for the badge's burst, the "+$" and the zoomed line to settle.
const SETTLE = 20;

export function reviewFrames({ beats, shots, zooms, countUp, cues, banners, drops, buddy }) {
  const beat = (shot) => beats.find((b) => b.shot === shot);
  const zoom = zooms.find((z) => z.target === 'remainingLine');
  const badge = cues.find((c) => c.type === 'impact');
  const last = (s) => s && s.endFrame - 1;
  const inBeat = (frame) => beats.find((b) => frame >= b.showFrom && frame < b.showTo);
  // A moment after `frame` that is still in the visuals of the beat it falls in.
  const after = (frame) => Math.min(frame + SETTLE, inBeat(frame).showTo - 1);
  const middle = (b) => Math.floor((b.showFrom + b.showTo) / 2);
  // Beats still drawn as placeholder cards.
  const placeholders = beats.filter(
    (b) => !['hook', 'end-card', ...APP_SHOTS].includes(b.shot) && !banners.some((banner) => banner.beatId === b.id)
  );
  // Each banner once it has landed, and before the next one does.
  const landed = banners.map((banner, i) => [
    `05-banner-${banner.time}`,
    Math.min(banner.startFrame + SETTLE, (banners[i + 1]?.startFrame ?? banner.endFrame) - 1),
  ]);

  // The cup just out of the Buddy's hand, before it crosses the Buddy: the frame
  // after the last one showing it held.
  const thrown = () => {
    const held = buddy.findLastIndex((p) => p?.cup?.held);
    const gone = buddy.findLastIndex((p) => p?.cup);
    return held >= 0 && gone > held + 1 ? held + 1 : undefined;
  };

  const hook = beat('hook');
  const moments = {
    '01-hook': hook && middle(hook),
    '02-today-zoom': zoom && after(zoom.endFrame),
    '03-kopi-toss': thrown(),
    '03-after-kopi': last(shots.find((s) => s.shot === 'log-kopi')),
    '04-gain': countUp ? Math.min(countUp.gainFrame + SETTLE, countUp.endFrame - 6) : undefined,
    // Only where the video plays the badge.
    ...(shots.some((s) => s.segment === 'badge') && {
      '05-bronze': badge && after(badge.frame),
    }),
    // The Allowance tab, held.
    ...Object.fromEntries(shots.filter((s) => s.shot === 'period-sheet').map((s) => [`05-${s.beatId}`, last(s)])),
    ...Object.fromEntries(
      drops.map((d) => ['05-phone-plan', Math.min(d.landFrame + SETTLE, d.endFrame - 1)])
    ),
    ...(shots.some((s) => s.shot === 'friends') && {
      '05-leaderboard': last(shots.find((s) => s.shot === 'friends')),
    }),
    ...Object.fromEntries(placeholders.map((b) => [`05-${b.id}`, middle(b)])),
    ...Object.fromEntries(landed),
    '06-end-card': beat('end-card') && beat('end-card').showTo - 1,
  };
  return Object.entries(moments).map(([name, frame]) => {
    if (frame === undefined) throw new Error(`the video has no frame for the review still ${name}`);
    return { name, frame };
  });
}
