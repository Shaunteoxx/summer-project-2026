import { SCREEN } from '../../layers/phone.js';
import { CAPTION_BAND, onPhone, REST, SAFE, through } from '../camera.js';
import { boxOf, REST_SPOT } from './actions.js';
import { BOUNCE } from './buddy.js';
import { RIPPLE_FRAMES, RIPPLE_RADIUS, taps } from './taps.js';

export const ZOOM_FRAMES = 14;
// The number beat lets the phone finish rising before it pushes in.
const AFTER_ENTRANCE = 18;
// Where a zoomed figure's centre goes: above the captions.
const FOCUS = { x: 540, y: 760 };
const AIR = 16;
// Pushes in until a clip pixel is a canvas pixel, so the figure stays sharp, or
// less if the box would not fit the safe area.
const onBox = (manifest, shot, name) => {
  const box = manifest.boxes?.[name];
  if (!box) throw new Error(`shot "${shot}" has no box "${name}" to zoom to`);
  const topLeft = onPhone(manifest, box);
  const bottomRight = onPhone(manifest, { x: box.x + box.width, y: box.y + box.height });
  const scale = Math.min(manifest.width / SCREEN.width, (SAFE.right - SAFE.left) / (bottomRight.x - topLeft.x));
  return {
    scale,
    x: FOCUS.x - (scale * (topLeft.x + bottomRight.x)) / 2,
    y: FOCUS.y - (scale * (topLeft.y + bottomRight.y)) / 2,
  };
};

// Lifts the phone, without scaling it, until the lowest tap clears the captions.
const aboveCaptions = (beatTaps) => {
  const ys = beatTaps.map((tap) => tap.y);
  const lift = Math.max(0, Math.max(...ys) - (CAPTION_BAND.top - RIPPLE_RADIUS - AIR));
  if (Math.min(...ys) - lift < SAFE.top) {
    throw new Error('shot "log-kopi": its taps are too far apart to fit between the top of the video and the captions');
  }
  return { ...REST, y: -lift };
};

// Lifts a view until the lowest tap's ripple ends above the Buddy, standing.
const aboveBuddy = (view, beatTaps) => {
  const limit = boxOf(REST_SPOT).top - BOUNCE - RIPPLE_RADIUS - AIR;
  const lowest = Math.max(...beatTaps.map((tap) => through(view, tap).y));
  return { ...view, y: view.y - Math.max(0, lowest - limit) };
};

// The camera's moves, in order: { target, startFrame, endFrame, view }. `target`
// names the manifest box pushed in on, or is null for a move that isn't a zoom.
export function zooms(inputs, timeline) {
  const { shots: manifests } = inputs;
  const tapped = taps(inputs, timeline).taps;
  const moves = timeline.shots.flatMap(({ beatId, shot, segment, startFrame, endFrame }) => {
    const manifest = manifests[shot];
    const move = (target, start, view, by = Infinity) => ({
      beatId,
      // A beat can play two recordings, so a zoom says whose box it is.
      shot,
      target,
      startFrame: start,
      endFrame: Math.min(start + ZOOM_FRAMES, by, endFrame),
      view,
    });
    const zoom = (target, start) => move(target, start, onBox(manifest, shot, target));

    if (shot === 'home-d') return [zoom('remainingLine', startFrame + AFTER_ENTRANCE)];
    if (shot === 'log-kopi') {
      const beatTaps = tapped.filter((tap) => tap.beatId === beatId);
      if (!beatTaps.length) return [zoom('homeHero', startFrame)];
      return [
        // Starts ahead of the cut if it has to, so it is still by the first tap.
        move(null, beatTaps[0].frame - ZOOM_FRAMES, aboveCaptions(beatTaps), beatTaps[0].frame),
        zoom('homeHero', beatTaps.at(-1).frame + RIPPLE_FRAMES),
      ];
    }
    // The friends are shown on a card (pieces/cards.js), not on the phone.
    if (shot === 'friends') return [];
    // Pushed in on the tabs and the line, before the first tap. The tabs sit
    // lower until the line under them grows the sheet, so the view is lifted
    // for the first taps.
    if (shot === 'period-sheet') {
      const view = onBox(manifest, shot, 'periodModes');
      return [move('periodModes', startFrame, aboveBuddy(view, tapped.filter((tap) => tap.beatId === beatId)))];
    }
    // Pushed in on the row before it drops in (pieces/drop.js).
    if (shot === 'phone-plan') return [zoom('phonePlanRow', startFrame)];
    // The count-up is drawn over the whole phone.
    if (segment === 'countUp') return [move(null, startFrame, REST)];
    return [zoom('streakCount', startFrame)];
  });
  return { zooms: moves };
}
