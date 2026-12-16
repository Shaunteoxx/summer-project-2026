import { Easing, interpolate } from 'remotion';
import { SCREEN } from '../../layers/phone.js';
import { onPhone, SAFE, through } from '../camera.js';

// The bills beat: the recorded Phone plan row is left out of the list, then
// drops back into its place. The row is a crop of the recording, never drawn.

// Frames after the camera has pushed in before the row drops, and how long it
// falls for.
const WAIT = 8;
const FALL = 14;
// Canvas px above its place that the row drops from, and the frames it fades in.
const LIFT = 200;
const FADE = 4;
// The app's one ease-out.
const ease = Easing.bezier(0.32, 0.72, 0, 1);

export function drop({ shots: manifests }, { shots, zooms }) {
  const drops = shots
    .filter((shot) => shot.shot === 'phone-plan')
    .map((shot) => {
      const manifest = manifests[shot.shot];
      // The zoom has refused a recording without the row's box.
      const zoom = zooms.find((z) => z.beatId === shot.beatId && z.target === 'phonePlanRow');
      const box = manifest.boxes.phonePlanRow;
      if (!manifest.surface) throw new Error(`shot "phone-plan" records no surface to leave in the row's place: run npm run record`);
      const lift = LIFT / ((SCREEN.width / manifest.width) * zoom.view.scale);
      const top = through(zoom.view, onPhone(manifest, { x: box.x, y: box.y - lift })).y;
      if (box.y < lift || top < SAFE.top) throw new Error(`beat "${shot.beatId}": no room on screen to lift the Phone plan row`);
      const dropFrame = zoom.endFrame + WAIT;
      const { beatId, clip, startFrame, endFrame } = shot;
      return {
        beatId,
        shot: shot.shot,
        clip,
        startFrame,
        endFrame,
        dropFrame,
        landFrame: dropFrame + FALL,
        box,
        lift,
        surface: manifest.surface,
        width: manifest.width,
        height: manifest.height,
      };
    });
  return { drops };
}

// The row on a frame: how far above its place (clip px), how solid, and how much
// shadow it casts for being lifted.
export function dropAt({ dropFrame, landFrame, lift }, frame) {
  const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };
  const fallen = interpolate(frame, [dropFrame, landFrame], [0, 1], { ...clamp, easing: ease });
  const opacity = frame < dropFrame ? 0 : Math.min(1, (frame - dropFrame + 1) / FADE);
  return { offset: lift * (1 - fallen), opacity, shadow: 1 - fallen };
}
