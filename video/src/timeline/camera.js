import { Easing } from 'remotion';
import { SCREEN } from '../layers/phone.js';

// The camera over the phone. A view puts a point of the canvas at rest at
// (view.x + view.scale * x, view.y + view.scale * y).
export const REST = { scale: 1, x: 0, y: 0 };

// The band the captions are drawn in (ticket 06).
export const CAPTION_BAND = { left: 108, right: 972, top: 1180, bottom: 1440 };
// The 9:16 safe area: the middle 80% across, clear of TikTok's top and bottom.
export const SAFE = { left: 108, right: 972, top: 260, bottom: 1500 };

// What the scenes drawn in code keep to, so the Buddy under them covers neither:
// the end card, with it standing, and the hook, with it peeking.
export const SCENE_BOX = { left: SAFE.left, right: SAFE.right, top: SAFE.top, bottom: 850 };
export const HOOK_BOX = { ...SCENE_BOX, bottom: 860 };

// The app's one ease-out.
const ease = Easing.bezier(0.32, 0.72, 0, 1);

// Where a clip pixel lands on the canvas at rest.
export const onPhone = (manifest, { x, y }) => {
  const k = SCREEN.width / manifest.width;
  return { x: SCREEN.x + x * k, y: SCREEN.y + y * k };
};

export const through = (view, { x, y }) => ({ x: view.x + view.scale * x, y: view.y + view.scale * y });

// The view on a frame: each move in turn eases from where the last one ended to
// its own view, and holds there. Moves must not overlap.
export const cameraAt = (zooms, frame) =>
  zooms.reduce((from, { startFrame, endFrame, view }) => {
    if (frame <= startFrame) return from;
    const p = frame >= endFrame ? 1 : ease((frame - startFrame) / (endFrame - startFrame));
    const mix = (key) => from[key] + (view[key] - from[key]) * p;
    return { scale: mix('scale'), x: mix('x'), y: mix('y') };
  }, REST);

// The phone's 3D tilt in degrees about the screen's centre: each tilt eases from
// its own angles to flat over its frames, and is flat after. Tilts must not
// overlap, and must be flat by the time a zoom target comes into focus.
export const tiltAt = (tilts, frame) =>
  tilts.reduce(
    (sum, { startFrame, endFrame, from }) => {
      const p = frame >= endFrame ? 1 : frame <= startFrame ? 0 : ease((frame - startFrame) / (endFrame - startFrame));
      return { x: sum.x + from.x * (1 - p), y: sum.y + from.y * (1 - p) };
    },
    { x: 0, y: 0 },
  );
