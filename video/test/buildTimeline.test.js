import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import realScript from '../script.json';
import script from './fixtures/script.json';

describe('beats', () => {
  it('play in script order with no gaps or overlaps, at 30 fps', () => {
    const { fps, beats, durationInFrames } = buildTimeline({ script });
    expect(fps).toBe(30);
    // With no voice a beat lasts its maximum: 3, 3, 6, 6, 3 and 4 seconds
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
  it.each(['spoken', 'caption', 'shot', 'buddy'])('refuses a blank %s, naming the beat', (field) => {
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

describe('the Buddy action', () => {
  it.each(['peek', 'hopOnto', 'catchAndToss', 'jump', 'stand', 'ringBell', 'wave', 'hopIntoIcon'])(
    'allows %s and keeps it on the beat',
    (buddy) => {
      expect(buildTimeline({ script: withBeat('kopi', { buddy }) }).beats[2].buddy).toBe(buddy);
    },
  );

  it.each(['fly', 'Peek', 'constructor'])('refuses the unknown action %s, naming the beat', (buddy) => {
    expect(build(withBeat('kopi', { buddy }))).toThrow(/beat "kopi".*unknown Buddy action/);
  });
});

describe('segments', () => {
  it.each([
    ['tomorrow', 'countdown'],
    ['tomorrow', ''],
    ['number', 'badge'],
    ['tomorrow', 7],
  ])('refuses a segment the shot does not have, naming the beat: %s %o', (id, segment) => {
    expect(build(withBeat(id, { segment }))).toThrow(new RegExp(`beat "${id}".*segment`));
  });
});

describe('lengths', () => {
  it.each([[undefined], ['7'], [0], [-1]])('refuses a maximum of %o, naming the beat', (maxSeconds) => {
    expect(build(withBeat('kopi', { maxSeconds }))).toThrow(/beat "kopi".*maximum/);
  });

  it.each([
    ['under 23 s', 3, '22.0'],
    ['over 27 s', 8.6, '27.6'],
  ])('refuses a total %s, naming each beat and its length', (_, maxSeconds, total) => {
    const s = withBeat('kopi', { maxSeconds });
    expect(build(s)).toThrow(`total ${total} s is outside 23–27 s`);
    expect(build(s)).toThrow(/hook 3\.0 s, number 3\.0 s, kopi \d+\.\d s, tomorrow 6\.0 s, streak 3\.0 s, end 4\.0 s/);
  });

  it.each([
    [4, 690],
    [8, 810],
  ])('accepts a total on the limit: kopi %s s', (maxSeconds, frames) => {
    expect(buildTimeline({ script: withBeat('kopi', { maxSeconds }) }).durationInFrames).toBe(frames);
  });

  it.each([[[]], [undefined], ['hook']])('refuses a script with no beats: %o', (beats) => {
    expect(build({ ...script, beats })).toThrow(/no beats/);
  });
});

// Each real line at 2.5 s, with a word every quarter of a second or less.
const spoken = (beat) => {
  const texts = beat.caption.split(' ');
  const each = 2.5 / texts.length;
  const words = texts.map((text, i) => ({ text, start: i * each, end: (i + 1) * each }));
  return { spoken: beat.spoken, caption: beat.caption, file: 'a.wav', seconds: 2.5, words, loudness: [], levelDb: -20 };
};

describe('the real script file', () => {
  const rows = [
    ['hook', "POV: it's the 20th… and you've no idea what you can still spend.", 'hook', undefined, 'peek'],
    ['number', 'I give you one number: what you can spend today.', 'home-d', undefined, 'hopOnto'],
    ['kopi', 'Grab a kopi, log it in seconds.', 'log-kopi', undefined, 'catchAndToss'],
    ['tomorrow', 'Spend less today, and tomorrow gets more.', 'home-d1', 'countUp', 'jump'],
    ['allowance', "Allowance paid in one go? I'll spread it over the months.", 'period-sheet', undefined, 'stand'],
    ['bills', 'Bills that repeat? I add them for you.', 'phone-plan', undefined, 'stand'],
    ['notifications', "I'll ping you each morning, and nudge you at night.", 'banners', undefined, 'ringBell'],
    ['friends', 'Keep your streak, and see which friend saves the most.', 'friends', undefined, 'wave'],
    ['end', 'Broke No More.', 'end-card', undefined, 'hopIntoIcon'],
  ];

  it("holds the spec's nine beats, word for word", () => {
    expect(realScript.beats.map((b) => [b.id, b.spoken, b.shot, b.segment, b.buddy])).toEqual(rows);
    for (const beat of realScript.beats) {
      expect(beat.caption).toBe(beat.spoken);
      expect(beat).not.toHaveProperty('minSeconds');
    }
    expect(realScript).toMatchObject({ voice: 'af_heart', music: '834', musicLevel: 8 });
  });

  it('builds with a line for each beat', () => {
    const lines = Object.fromEntries(realScript.beats.map((b) => [b.id, spoken(b)]));
    const { beats } = buildTimeline({ script: realScript, voice: { voice: 'af_heart', lines } });
    // The last beat holds 1 s after the hop lands, in place of the 0.2 s tail.
    expect(beats.map((b) => b.endFrame - b.startFrame)).toEqual([...Array(8).fill(84), 108]);
  });

  it('keeps each caption word’s punctuation on screen', () => {
    const lines = Object.fromEntries(realScript.beats.map((b) => [b.id, spoken(b)]));
    const { captions } = buildTimeline({ script: realScript, voice: { voice: 'af_heart', lines } });
    for (const beat of realScript.beats) {
      const shown = captions.filter((p) => p.beatId === beat.id).flatMap((p) => p.words.map((w) => w.text));
      expect(shown.join(' ')).toBe(beat.caption);
    }
  });
});
