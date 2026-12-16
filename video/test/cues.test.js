import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import script from './fixtures/script.json';
import shots from './fixtures/shots.json';

// The fixture script's beats: hook 0-90, number 90-180, kopi 180-360,
// tomorrow 360-540, streak 540-630, end 630-750.
const build = (inputs = { shots }) => buildTimeline({ script, ...inputs });
const of = (type, timeline = build()) => timeline.cues.filter((cue) => cue.type === type);
const withShot = (name, changes) => ({ ...shots, [name]: { ...shots[name], ...changes } });

describe('sound-effect cues', () => {
  it('whoosh 2 frames ahead of each cut to another shot', () => {
    // tomorrow -> streak stays on home-d1, so it is not a cut
    expect(of('whoosh').map((c) => [c.frame, c.startFrame])).toEqual([
      [90, 88],
      [180, 178],
      [360, 358],
      [630, 628],
    ]);
  });

  it('click on each tap’s frame', () => {
    expect(of('click').map((c) => [c.frame, c.startFrame])).toEqual(
      [189, 210, 221, 227, 233, 239, 251, 266, 279].map((frame) => [frame, frame]),
    );
  });

  it('pop on the frame the "+$" appears', () => {
    expect(of('pop').map((c) => [c.frame, c.startFrame])).toEqual([[414, 414]]);
  });

  it('hit on the frame the Bronze badge appears', () => {
    // home-d1 plays in the streak beat from frame 540; the badge is on clip frame 18
    expect(of('impact').map((c) => [c.frame, c.startFrame])).toEqual([[558, 558]]);
    expect(of('impact', build({ shots: withShot('home-d1', { badgeFrame: 30 }) }))[0].frame).toBe(570);
  });

  it.each([[undefined], [150]])('refuses a recording whose badge is never on screen: %o', (badgeFrame) => {
    expect(() => build({ shots: withShot('home-d1', { badgeFrame }) })).toThrow(/home-d1.*badge/);
  });

  it('rise into the end card, ending on its first frame', () => {
    const [riser, ...rest] = of('riser');
    expect(rest).toEqual([]);
    expect(riser.frame).toBe(630);
    expect(riser.startFrame + riser.durationInFrames).toBe(630);
    // the kit's riser is 2.0 s long
    expect(riser.durationInFrames).toBe(60);
  });

  it('vary takes between repeats, the same way every time', () => {
    for (const type of ['click', 'whoosh']) {
      const files = of(type).map((c) => c.file);
      expect(new Set(files).size).toBeGreaterThan(1);
      files.slice(1).forEach((file, i) => expect(file).not.toBe(files[i]));
    }
    expect(build().cues).toEqual(build().cues);
  });

  it('use files that are in the package, within the video', () => {
    const { cues, durationInFrames } = build();
    for (const cue of cues) {
      expect(existsSync(new URL(`../public/${cue.file}`, import.meta.url)), cue.file).toBe(true);
      expect(cue.startFrame).toBeGreaterThanOrEqual(0);
      expect(cue.startFrame + cue.durationInFrames).toBeLessThanOrEqual(durationInFrames);
    }
    expect(existsSync(new URL('../public/sfx/LICENSES.md', import.meta.url))).toBe(true);
  });

  it('are only the cuts and the riser when nothing has been recorded', () => {
    expect(new Set(build({}).cues.map((c) => c.type))).toEqual(new Set(['whoosh', 'riser']));
  });
});
