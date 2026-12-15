import { staticFile } from 'remotion';

const SHOTS = ['home-d', 'log-kopi', 'home-d1', 'period-sheet', 'phone-plan', 'friends'];

// The manifests `npm run record` wrote, by shot name, or null when nothing has
// been recorded. A shot missing from a partial set is refused by the timeline.
export const loadShots = async () => {
  const found = await Promise.all(
    SHOTS.map(async (shot) => {
      const response = await fetch(staticFile(`generated/shots/${shot}.json`));
      return response.ok ? [shot, await response.json()] : null;
    })
  );
  const recorded = found.filter(Boolean);
  return recorded.length ? Object.fromEntries(recorded) : null;
};
