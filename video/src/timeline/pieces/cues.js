import { videoFrameOf } from './shots.js';

// Real recorded CC0 sounds from the sound-effects skill's library, copied into
// public/sfx/ (licences in public/sfx/LICENSES.md). Each take is its file, its
// length in seconds, and its gain in dB against the voice (which plays at 0).
// The gains even out the takes and keep every effect under the voice; the
// final mix and its loudness are not set here.
const SOUNDS = {
  whoosh: [
    ['kit/whoosh.ogg', 0.424, -20],
    ['whoosh/fs830856.ogg', 0.397, -22],
    ['whoosh/fs-127197-fast-simple-chop-5-aif.ogg', 0.477, -20],
    ['whoosh/fs810485.ogg', 0.588, -18],
  ],
  click: [
    ['kit/click.ogg', 0.09, -14],
    ['click/fs788933.ogg', 0.123, -14],
    ['click/kenney-interface-click-001.ogg', 0.094, -11],
  ],
  pop: [['kit/pop.ogg', 0.113, -18]],
  impact: [['kit/impact.ogg', 0.271, -20]],
  riser: [['kit/riser.ogg', 2.014, -19]],
  land: [
    ['impact/kenney-impact-impactsoft-heavy-000.ogg', 0.53, -22],
    ['impact/kenney-impact-impactsoft-heavy-001.ogg', 0.57, -22],
  ],
  bell: [['ding/fs-571513-soft-notifications-bell-ding-d.ogg', 0.695, -16]],
};

const WHOOSH_LEAD = 2;

// The video frame the new badge arrives on, in each beat that plays it.
function badges(manifests, shots) {
  return shots
    .filter((shot) => shot.segment === 'badge')
    .map((shot) => {
      const { badgeFrame } = manifests[shot.shot];
      if (!(badgeFrame >= shot.from && badgeFrame < shot.to)) {
        throw new Error('shot "home-d1" never shows its new badge: run npm run record');
      }
      return shot.startFrame + videoFrameOf(shot, badgeFrame);
    });
}

// Each sound effect, in the order it starts: `frame` is the moment it marks, and
// it plays from `startFrame` for `durationInFrames`.
export function cues({ shots: manifests }, { fps, beats, shots, taps, countUp, buddy }) {
  const used = {};
  const cue = (type, frame, startFrame) => {
    const takes = SOUNDS[type];
    // Takes go round in turn, so no repeat sounds twice running and every render
    // is the same.
    const [name, seconds, gainDb] = takes[(used[type] = (used[type] ?? -1) + 1) % takes.length];
    return { type, frame, startFrame, durationInFrames: Math.ceil(seconds * fps), file: `sfx/${name}`, gainDb };
  };

  const cuts = beats.filter((beat, i) => i > 0 && beat.shot !== beats[i - 1].shot);
  // A beat that plays two recordings cuts between them too.
  const within = shots.filter((shot, i) => shot.beatId === shots[i - 1]?.beatId);
  const placed = [...cuts.map((b) => b.showFrom), ...within.map((s) => s.startFrame)]
    .sort((a, b) => a - b)
    .map((frame) => cue('whoosh', frame, frame - WHOOSH_LEAD));
  placed.push(...taps.map(({ frame }) => cue('click', frame, frame)));
  if (countUp) placed.push(cue('pop', countUp.gainFrame, countUp.gainFrame));
  placed.push(...badges(manifests, shots).map((frame) => cue('impact', frame, frame)));

  // The Buddy's feet touching down.
  const landed = buddy.flatMap((pose, frame) => (pose.stage === 'land' && buddy[frame - 1]?.stage !== 'land' ? [frame] : []));
  placed.push(...landed.map((frame) => cue('land', frame, frame)));

  // Each time the Buddy strikes its bell.
  const rung = buddy.flatMap((pose, frame) => (pose.bell?.swing === 0 && buddy[frame - 1]?.bell?.swing !== 0 ? [frame] : []));
  placed.push(...rung.map((frame) => cue('bell', frame, frame)));

  const endCard = beats.find((beat) => beat.shot === 'end-card');
  if (endCard) {
    const riser = cue('riser', endCard.showFrom, endCard.showFrom);
    // The nearest whole frame: rounding up would leave a gap before the hit.
    riser.durationInFrames = Math.round(SOUNDS.riser[0][1] * fps);
    riser.startFrame -= riser.durationInFrames;
    placed.push(riser);
  }

  return { cues: placed.sort((a, b) => a.startFrame - b.startFrame) };
}
