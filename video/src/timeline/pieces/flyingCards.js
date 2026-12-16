import { Easing } from 'remotion';
import { cameraAt, onPhone, through } from '../camera.js';

// The phone has finished rising by this frame of its shot.
const ARRIVED = 14;
// Clip pixels kept round the line.
const AIR = 24;
// Where the card is at the top of its flight, under the word beside it, and how much bigger it is there.
const APEX = { x: 540, y: 570 };
const APEX_SCALE = 1.5;
const APEX_TILT = -5;
const ease = Easing.bezier(0.32, 0.72, 0, 1);

// The card's box and turn on a frame: it eases from one keyframe to the next.
export function flyingAt({ path }, frame) {
  if (frame <= path[0].frame) return path[0];
  const last = path.at(-1);
  if (frame >= last.frame) return last;
  const i = path.findIndex((k) => k.frame > frame) - 1;
  const [a, b] = [path[i], path[i + 1]];
  const p = ease((frame - a.frame) / (b.frame - a.frame));
  const mix = (key) => a[key] + (b[key] - a[key]) * p;
  return { frame, left: mix('left'), top: mix('top'), width: mix('width'), height: mix('height'), turn: mix('turn') };
}

// "Left to spend today", cropped from the recording, lifts off the screen as the
// phone settles, flies up, and lands on the line as the camera pushes in on it.
export function flyingCards({ shots: manifests }, { shots, zooms }) {
  return {
    flyingCards: zooms
      .filter((zoom) => zoom.target === 'remainingLine')
      .slice(0, 1)
      .map((zoom) => {
        const { beatId, shot } = zoom;
        const manifest = manifests[shot];
        const playing = shots.find((s) => s.beatId === beatId && s.shot === shot);
        const line = manifest.boxes.remainingLine;
        const source = {
          x: Math.max(0, line.x - AIR),
          y: line.y - AIR,
          width: Math.min(manifest.width, line.x + line.width + AIR) - Math.max(0, line.x - AIR),
          height: line.height + 2 * AIR,
        };
        const startFrame = playing.startFrame + ARRIVED;
        const endFrame = zoom.endFrame;
        // Where the padded line is on the canvas under a view.
        const on = (view) => {
          const a = through(view, onPhone(manifest, source));
          const b = through(view, onPhone(manifest, { x: source.x + source.width, y: source.y + source.height }));
          return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y, turn: 0 };
        };
        const start = on(cameraAt(zooms, startFrame));
        const width = start.width * APEX_SCALE;
        const height = start.height * APEX_SCALE;
        const apex = { left: APEX.x - width / 2, top: APEX.y - height / 2, width, height, turn: APEX_TILT };
        const midFrame = Math.round((startFrame + endFrame) / 2);
        return {
          beatId,
          shot,
          clip: playing.clip,
          // The clip plays on from where the phone's own copy of it has got to.
          from: playing.from + (startFrame - playing.startFrame) * playing.rate,
          to: playing.to,
          rate: playing.rate,
          natural: { width: manifest.width, height: manifest.height },
          source,
          startFrame,
          endFrame,
          path: [
            { frame: startFrame, ...start },
            { frame: midFrame, ...apex },
            { frame: endFrame, ...on(zoom.view) },
          ],
        };
      }),
  };
}
