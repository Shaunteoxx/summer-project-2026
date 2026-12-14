import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import realScript from '../script.json';
import script from './fixtures/script.json';

describe('beats', () => {
  it('play in script order with no gaps or overlaps, at 30 fps', () => {
    const { fps, beats, durationInFrames } = buildTimeline({ script });
    expect(fps).toBe(30);
    // 3, 3, 6, 6, 3 and 4 seconds: the spec's table
    expect(beats.map((b) => [b.id, b.startFrame, b.endFrame])).toEqual([
      ['hook', 0, 90],
      ['number', 90, 180],
      ['kopi', 180, 360],
      ['tomorrow', 360, 540],
      ['streak', 540, 630],
      ['end', 630, 750],
    ]);
    expect(durationInFrames).toBe(750);
  });
});

const withBeat = (id, changes) => ({
  ...script,
  beats: script.beats.map((b) => (b.id === id ? { ...b, ...changes } : b)),
});
const build = (s) => () => buildTimeline({ script: s });

describe('refusals', () => {
  it.each([
    ['Only $5 left.'],
    ['It costs 1.80.'],
    ['Five dollars left.'],
    ['Save eighty cents.'],
    ['You have SGD left.'],
    ['The 20th, with 40 to spend.'],
  ])('refuses an amount in the spoken text, naming the beat: %s', (spoken) => {
    expect(build(withBeat('number', { spoken }))).toThrow(/beat "number".*amount/);
  });

  it('allows an ordinal date', () => {
    const dates = 'The 1st, 2nd, 3rd and 20th.';
    expect(build(withBeat('number', { spoken: dates, caption: dates }))).not.toThrow();
  });
});

describe('blank beats and unknown shots', () => {
  it.each(['spoken', 'caption', 'shot'])('refuses a blank %s, naming the beat', (field) => {
    for (const value of ['   ', '', undefined, ['a'], 7]) {
      expect(build(withBeat('kopi', { [field]: value }))).toThrow(new RegExp(`beat "kopi".*${field}`));
    }
  });

  it('refuses a beat with no id, naming its position', () => {
    expect(build(withBeat('kopi', { id: '' }))).toThrow(/beat 3.*id/);
  });

  it('refuses a shot it does not know, naming the beat', () => {
    expect(build(withBeat('streak', { shot: 'home-d2' }))).toThrow(/beat "streak".*unknown shot "home-d2"/);
  });
});

describe('lengths', () => {
  it.each([
    [{ minSeconds: undefined }],
    [{ maxSeconds: '7' }],
    [{ minSeconds: 0 }],
    [{ minSeconds: 7, maxSeconds: 5 }],
    // 180.3 to 180.6 frames: no whole frame is inside
    [{ minSeconds: 6.01, maxSeconds: 6.02 }],
  ])('refuses bounds a beat cannot fit, naming the beat: %o', (bounds) => {
    expect(build(withBeat('kopi', bounds))).toThrow(/beat "kopi".*length/);
  });

  it('keeps a beat inside bounds that hold only one whole frame', () => {
    const { beats } = buildTimeline({ script: withBeat('kopi', { minSeconds: 5.99, maxSeconds: 6.01 }) });
    expect(beats[2].endFrame - beats[2].startFrame).toBe(180);
  });

  it.each([
    ['under 23 s', { minSeconds: 3, maxSeconds: 3 }, '22.0'],
    ['over 27 s', { minSeconds: 8.1, maxSeconds: 9 }, '27.6'],
  ])('refuses a total %s, naming each beat and its length', (_, bounds, total) => {
    const s = withBeat('kopi', bounds);
    expect(build(s)).toThrow(`total ${total} s is outside 23–27 s`);
    expect(build(s)).toThrow(/hook 3\.0 s, number 3\.0 s, kopi \d\.\d s, tomorrow 6\.0 s, streak 3\.0 s, end 4\.0 s/);
  });

  it.each([
    [{ minSeconds: 4, maxSeconds: 4 }, 690],
    [{ minSeconds: 8, maxSeconds: 8 }, 810],
  ])('accepts a total on the limit: %o', (bounds, frames) => {
    expect(buildTimeline({ script: withBeat('kopi', bounds) }).durationInFrames).toBe(frames);
  });

  it.each([[[]], [undefined], ['hook']])('refuses a script with no beats: %o', (beats) => {
    expect(build({ ...script, beats })).toThrow(/no beats/);
  });
});

describe('the real script file', () => {
  it('builds the six beats from the spec: 25 s target, 773 frames with no voice', () => {
    const { beats, durationInFrames } = buildTimeline({ script: realScript });
    expect(beats.map((b) => [b.id, b.shot])).toEqual([
      ['hook', 'hook'],
      ['number', 'home-d'],
      ['kopi', 'log-kopi'],
      ['tomorrow', 'home-d1'],
      ['streak', 'home-d1'],
      ['end', 'end-card'],
    ]);
    expect(durationInFrames).toBe(773);
    expect(realScript).toMatchObject({ voice: 'af_heart', music: '834' });
  });
});
