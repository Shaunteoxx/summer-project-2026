import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import script from './fixtures/script.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

const withBeat = (base, id, changes) => ({
  ...base,
  beats: base.beats.map((b) => (b.id === id ? { ...b, ...changes } : b)),
});

describe('respellings', () => {
  it('allows a spoken respelling that keeps the word count', () => {
    const s = withBeat(script, 'kopi', { spoken: 'Grab a koh-pee.' });
    expect(() => buildTimeline({ script: s })).not.toThrow();
  });

  it.each([['Grab a koh pee.'], ['Grab kopi.']])('refuses one that changes the word count, naming the beat: %s', (spoken) => {
    const s = withBeat(script, 'kopi', { spoken });
    expect(() => buildTimeline({ script: s })).toThrow(/beat "kopi".*word/);
  });
});

const withLine = (id, changes) => ({ ...voice, lines: { ...voice.lines, [id]: { ...voice.lines[id], ...changes } } });
const build = (s, v = voice) => () => buildTimeline({ script: s, voice: v });

describe('beats sized from their voice lines', () => {
  it('last exactly 0.1 s, the line, then 0.2 s, in order with no gaps', () => {
    const { beats, durationInFrames } = buildTimeline({ script: voiced, voice });
    // 3 frames, the line's, then 6
    expect(beats.map((b) => [b.id, b.startFrame, b.endFrame])).toEqual([
      ['hook', 0, 99],
      ['number', 99, 189],
      ['kopi', 189, 318],
      ['tomorrow', 318, 507],
      ['streak', 507, 576],
      // The end beat's hop lands as its line finishes and the card holds 1 s.
      ['end', 576, 715],
    ]);
    expect(durationInFrames).toBe(715);
  });

  it('places each line inside its beat, 0.1 s after the beat starts', () => {
    const { beats } = buildTimeline({ script: voiced, voice });
    expect(beats[1].voice).toEqual({ file: 'generated/voice/number.wav', startFrame: 102, endFrame: 183 });
    for (const beat of beats.filter((b) => b.id !== 'end')) {
      expect(beat.voice.startFrame).toBe(beat.startFrame + 3);
      expect(beat.voice.endFrame).toBe(beat.endFrame - 6);
    }
    // The end beat holds 1 s after its landing instead of the 0.2 s tail.
    const end = beats.find((b) => b.id === 'end');
    expect(end.voice.startFrame).toBe(end.startFrame + 3);
    expect(end.endFrame - end.voice.endFrame).toBe(31);
  });

  const hookMax = { ...voiced, beats: voiced.beats.map((b) => (b.id === 'hook' ? { ...b, maxSeconds: 3.5 } : b)) };

  it('fits a line that fills the maximum exactly', () => {
    // 3.5 s is 105 frames: 3 + 96 + 6
    const { beats } = buildTimeline({ script: hookMax, voice: withLine('hook', { seconds: 3.2 }) });
    expect(beats[0].endFrame).toBe(105);
  });

  it.each([3.21, 60])('refuses a line of %s s that does not fit its beat, naming the beat', (seconds) => {
    expect(build(hookMax, withLine('hook', { seconds }))).toThrow(/beat "hook".*3\.5 s maximum/);
  });

  it('still refuses a total outside 23–27 s', () => {
    const short = Object.fromEntries(Object.entries(voice.lines).map(([id, line]) => [id, { ...line, seconds: 1 }]));
    expect(build(voiced, { ...voice, lines: short })).toThrow(/total 8\.7 s is outside/);
  });
});

describe('a voice manifest that does not match the script', () => {
  it('refuses a missing line, naming the beat', () => {
    const { kopi, ...lines } = voice.lines;
    expect(build(voiced, { ...voice, lines })).toThrow(/beat "kopi" has no voice line/);
  });

  it.each([
    [{ spoken: 'Grab a teh.' }],
    [{ caption: 'Grab a teh.' }],
  ])('refuses a line rendered from other words, naming the beat: %o', (changes) => {
    expect(build(voiced, withLine('kopi', changes))).toThrow(/beat "kopi".*out of date/);
  });

  it.each([[undefined], [0], [NaN], ['3']])('refuses a line with length %o, naming the beat', (seconds) => {
    expect(build(voiced, withLine('kopi', { seconds }))).toThrow(/beat "kopi".*length/);
  });

  it('refuses a manifest rendered in another voice', () => {
    expect(build({ ...voiced, voice: 'other-voice' })).toThrow(/fixture-voice.*other-voice/);
  });
});
