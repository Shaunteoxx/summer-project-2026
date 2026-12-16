import { BANNER, fitsBanner } from '../banner.js';

const TIMES = ['morning', 'night'];

function words(notifications, beatId, time, part) {
  const value = notifications?.[time]?.[part === 'text' ? 'body' : 'title'];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`beat "${beatId}" has no ${time} notification ${part}: run npm run record`);
  }
  if (!fitsBanner(value, BANNER[part])) {
    throw new Error(`beat "${beatId}": the ${time} ${part} does not fit the banner in two lines: "${value}"`);
  }
  return value;
}

// The two notifications, drawn over their beat: the morning's as it starts, the
// night's halfway through, both to its end. The words are the server's, as sent.
export function banners({ notifications, shots }, { beats }) {
  // With nothing recorded at all, the beat stays a placeholder, as a shot does.
  if (!shots && !notifications) return { banners: [] };
  return {
    banners: beats
      .filter((beat) => beat.shot === 'banners')
      .flatMap((beat) =>
        TIMES.map((time, index) => ({
          beatId: beat.id,
          time,
          title: words(notifications, beat.id, time, 'title'),
          body: words(notifications, beat.id, time, 'text'),
          startFrame: beat.showFrom + Math.floor(((beat.showTo - beat.showFrom) * index) / TIMES.length),
          endFrame: beat.showTo,
        }))
      ),
  };
}
