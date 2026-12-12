import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { PEAK, wordScale } from '../src/captions/emphasis.js';
import script from './fixtures/script.json';
import voice from './fixtures/voice.json';

const voiced = { ...script, voice: 'fixture-voice' };

// The real script's captions, each word 0.3 s long, 0.3 s apart, in a
// 23–27 s set of beats.
const speak = (caption, seconds) => {
  const words = caption.split(' ').map((text, i) => ({ text, start: i * 0.3, end: (i + 1) * 0.3 }));
  return { spoken: caption, caption, file: 'a.wav', seconds: seconds ?? words.at(-1).end, words };
};
const withCaption = (id, caption, line = speak(caption)) => ({
  script: {
    ...voiced,
    beats: voiced.beats.map((b) => (b.id === id ? { ...b, spoken: caption, caption, minSeconds: 6, maxSeconds: 9 } : b)),
  },
  voice: { ...voice, lines: { ...voice.lines, [id]: line } },
});
const pagesOf = (id, caption) =>
  buildTimeline(withCaption(id, caption))
    .captions.filter((page) => page.beatId === id)
    .map((page) => page.words.map((w) => w.text).join(' '));

describe('caption pages', () => {
  it.each([
    [
      "POV: it's the 20th… and you've no idea what you can still spend.",
      ["POV: it's", 'the 20th…', "and you've no", 'idea what you', 'can still spend.'],
    ],
    ['This app gives you one number: what you can spend today.', ['This app gives', 'you one number:', 'what you can', 'spend today.']],
    ['Grab a kopi, log it in a couple of taps…', ['Grab a kopi,', 'log it in', 'a couple', 'of taps…']],
    ['Broke No More. Free for students in Singapore. Link in bio.', ['Broke No More.', 'Free for students', 'in Singapore.', 'Link in bio.']],
  ])('hold 2–3 words, breaking at punctuation, in the script\'s spelling: %s', (caption, pages) => {
    expect(pagesOf('tomorrow', caption)).toEqual(pages);
  });

  it('never leave one word on its own, however long the line', () => {
    for (let count = 2; count <= 20; count += 1) {
      const caption = Array.from({ length: count }, () => 'go').join(' ');
      const sizes = pagesOf('tomorrow', caption).map((page) => page.split(' ').length);
      expect(sizes.every((n) => n === 2 || n === 3)).toBe(true);
      expect(sizes.reduce((a, b) => a + b)).toBe(count);
    }
  });

  it('show a one-word line as it is', () => {
    expect(pagesOf('tomorrow', 'Today.')).toEqual(['Today.']);
  });

  it('show the caption spelling, not the respelling', () => {
    const inputs = withCaption('kopi', 'Grab a kopi.');
    inputs.script.beats[2].spoken = 'Grab a koh-pee.';
    inputs.voice.lines.kopi = { ...inputs.voice.lines.kopi, spoken: 'Grab a koh-pee.' };
    const words = buildTimeline(inputs).captions.filter((p) => p.beatId === 'kopi').flatMap((p) => p.words);
    expect(words.map((w) => w.text)).toEqual(['Grab', 'a', 'kopi.']);
  });
});

describe('caption timing', () => {
  const line = {
    ...speak('Link in bio, today.', 2.6),
    words: [
      { text: 'Link', start: 0.1, end: 0.4 },
      { text: 'in', start: 0.4, end: 0.6 },
      { text: 'bio,', start: 1.1, end: 1.4 },
      { text: 'today.', start: 1.5, end: 2.0 },
    ],
  };
  const { beats, captions } = buildTimeline(withCaption('tomorrow', 'Link in bio, today.', line));
  const start = beats.find((b) => b.id === 'tomorrow').voice.startFrame;
  const pages = captions.filter((p) => p.beatId === 'tomorrow');

  it('makes each word active over its own voice timing', () => {
    expect(pages.flatMap((p) => p.words).map((w) => [w.startFrame - start, w.endFrame - start])).toEqual([
      [3, 12],
      [12, 18],
      [33, 42],
      [45, 60],
    ]);
  });

  it('holds a page until the next one starts, and the last until its beat ends', () => {
    expect(pages.map((p) => [p.startFrame - start, p.endFrame - start])).toEqual([
      [3, 33],
      [33, beats.find((b) => b.id === 'tomorrow').endFrame - start],
    ]);
  });

  it('keeps every page inside its beat, without overlaps', () => {
    const all = buildTimeline({ script: voiced, voice }).captions;
    all.forEach((page, i) => {
      const beat = buildTimeline({ script: voiced, voice }).beats.find((b) => b.id === page.beatId);
      expect(page.startFrame).toBeGreaterThanOrEqual(beat.startFrame);
      expect(page.endFrame).toBeLessThanOrEqual(beat.endFrame);
      if (i > 0) expect(page.startFrame).toBeGreaterThanOrEqual(all[i - 1].endFrame);
    });
  });
});

describe('captions with no voice to follow', () => {
  it('are left out', () => {
    expect(buildTimeline({ script }).captions).toEqual([]);
  });
});

describe('a voice line that cannot time its captions', () => {
  it.each([
    ['no words', undefined],
    ['too few words', [{ text: 'Grab', start: 0, end: 0.3 }]],
    ['a word with no timing', ['Grab', 'a', 'kopi.'].map((text) => ({ text }))],
  ])('is refused, naming the beat: %s', (_, words) => {
    const inputs = withCaption('kopi', 'Grab a kopi.', { ...speak('Grab a kopi.'), words });
    expect(() => buildTimeline(inputs)).toThrow(/beat "kopi".*npm run voice/);
  });
});

describe('the spoken word', () => {
  const word = { startFrame: 10, endFrame: 20 };

  it('is the only one bigger than the rest', () => {
    expect([9, 20, 40].map((frame) => wordScale(frame, word))).toEqual([1, 1, 1]);
    expect(wordScale(10, word)).toBeGreaterThan(1);
  });

  it('grows to its peak in 3 frames and holds it', () => {
    expect([12, 19].map((frame) => wordScale(frame, word))).toEqual([PEAK, PEAK]);
    expect(wordScale(10, word)).toBeLessThan(wordScale(11, word));
  });
});
