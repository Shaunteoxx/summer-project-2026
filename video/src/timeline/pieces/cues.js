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
};

const WHOOSH_LEAD = 2;

// The video frame the new badge arrives on: in the home-d1 beat that plays the
// app's animation, not the one holding its first frame.
function badges(manifests, shots) {
  return shots
    .filter((shot) => shot.shot === 'home-d1' && shot.to > 1)
    .map(({ startFrame, from, to }) => {
      const { badgeFrame } = manifests['home-d1'];
      if (!(badgeFrame >= from && badgeFrame < to)) {
        throw new Error('shot "home-d1" never shows its new badge: run npm run record');
      }
      return startFrame + badgeFrame - from;
    });
}

// Each sound effect, in the order it starts: `frame` is the moment it marks, and
// it plays from `startFrame` for `durationInFrames`.
export function cues({ shots: manifests }, { fps, beats, shots, taps, countUp }) {
  const used = {};
  const cue = (type, frame, startFrame) => {
    const takes = SOUNDS[type];
    // Takes go round in turn, so no repeat sounds twice running and every render
    // is the same.
    const [name, seconds, gainDb] = takes[(used[type] = (used[type] ?? -1) + 1) % takes.length];
    return { type, frame, startFrame, durationInFrames: Math.ceil(seconds * fps), file: `sfx/${name}`, gainDb };
  };

  const cuts = beats.filter((beat, i) => i > 0 && beat.shot !== beats[i - 1].shot);
  const placed = cuts.map(({ startFrame }) => cue('whoosh', startFrame, startFrame - WHOOSH_LEAD));
  placed.push(...taps.map(({ frame }) => cue('click', frame, frame)));
  if (countUp) placed.push(cue('pop', countUp.gainFrame, countUp.gainFrame));
  placed.push(...badges(manifests, shots).map((frame) => cue('impact', frame, frame)));

  const endCard = beats.find((beat) => beat.shot === 'end-card');
  if (endCard) {
    const riser = cue('riser', endCard.startFrame, endCard.startFrame);
    // The nearest whole frame: rounding up would leave a gap before the hit.
    riser.durationInFrames = Math.round(SOUNDS.riser[0][1] * fps);
    riser.startFrame -= riser.durationInFrames;
    placed.push(riser);
  }

  return { cues: placed.sort((a, b) => a.startFrame - b.startFrame) };
}
