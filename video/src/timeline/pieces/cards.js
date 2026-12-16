import { SAFE } from '../camera.js';

// A card sits this high, clear of the Buddy at the top of its talking bounce,
// and so of the captions; its centre no lower than a zoomed figure's.
const BOTTOM = 840;
const CENTRE = 760;
// Clip pixels of the screen kept above the heading.
const AIR = 24;

// The part of the Friends recording the card shows: the Leaderboard heading and
// the friends' rows, stopping where Wei Ling's own row starts.
function friendsPart(manifest, beatId) {
  const box = (name) => {
    const found = manifest.boxes?.[name];
    if (!found) throw new Error(`beat "${beatId}": shot "friends" has no box "${name}": run npm run record`);
    return found;
  };
  const rows = (manifest.figures?.leaderboard ?? []).map((row, i) => ({ you: row.you, ...box(`leaderboardRow${i + 1}`) }));
  const friends = rows.filter((row) => !row.you);
  if (!friends.length) throw new Error(`beat "${beatId}": shot "friends" records no friends: run npm run record`);
  const you = rows.find((row) => row.you);
  if (you && friends.some((row) => row.y >= you.y)) {
    throw new Error(`beat "${beatId}": the friends can't be shown without Wei Ling's row, it sits above one of them`);
  }
  const top = box('leaderboardHeading').y - AIR;
  const bottom = Math.min(you?.y ?? Infinity, Math.max(...friends.map((row) => row.y + row.height)));
  return { x: 0, y: top, width: manifest.width, height: bottom - top };
}

// Real parts of a recording, shown enlarged in place of the phone: `source` in
// clip pixels, `at` on the canvas.
export function cards({ shots: manifests }, { shots }) {
  return {
    cards: shots
      .filter((shot) => shot.shot === 'friends')
      .map(({ beatId, shot, clip, startFrame, endFrame, from, to, rate }) => {
        const manifest = manifests[shot];
        const source = friendsPart(manifest, beatId);
        const scale = Math.min((SAFE.right - SAFE.left) / source.width, (BOTTOM - SAFE.top) / source.height);
        const width = source.width * scale;
        const height = source.height * scale;
        const at = {
          left: (SAFE.left + SAFE.right - width) / 2,
          top: Math.min(CENTRE - height / 2, BOTTOM - height),
          width,
          height,
        };
        const natural = { width: manifest.width, height: manifest.height };
        const row = manifest.boxes.leaderboardRow1;
        const topRow = {
          left: at.left + (row.x - source.x) * scale,
          top: at.top + (row.y - source.y) * scale,
          width: row.width * scale,
          height: row.height * scale,
        };
        return { beatId, shot, clip, startFrame, endFrame, from, to, rate, natural, source, at, topRow };
      }),
  };
}
