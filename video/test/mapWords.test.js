// Tokens as Kokoro returns them: punctuation is its own token, and `whitespace`
// marks where a spoken word ends.
import { describe, expect, it } from 'vitest';
import { mapWords } from '../src/voice/mapWords.js';

const token = (text, whitespace, start, end) => ({ text, whitespace, start, end });

const tokens = [
  token('POV', '', 0.25, 1.0),
  token(':', ' ', 1.0, 1.125),
  token('the', ' ', 1.125, 1.325),
  token('20th', '', 1.425, 2.2),
  token('…', ' ', 2.2, 2.3),
  token('koh', '', 2.3, 2.5),
  token('-', '', null, null),
  token('pee', '', 2.6, 2.9),
  token('.', '', 2.9, 3.0),
];
const beat = { id: 'hook', spoken: 'POV: the 20th… koh-pee.', caption: 'POV: the 20th… kopi.' };

describe('word timings mapped onto the caption words', () => {
  it('gives each caption word, punctuation kept, the timing of its spoken word', () => {
    expect(mapWords(beat, tokens)).toEqual([
      { text: 'POV:', start: 0.25, end: 1.0 },
      { text: 'the', start: 1.125, end: 1.325 },
      { text: '20th…', start: 1.425, end: 2.2 },
      { text: 'kopi.', start: 2.3, end: 2.9 },
    ]);
  });

  it('refuses a word with no timing, naming the beat', () => {
    const untimed = tokens.map((t) => (t.text === 'the' ? { ...t, start: null, end: null } : t));
    expect(() => mapWords(beat, untimed)).toThrow(/beat "hook".*no timing.*"the"/);
  });

  it('refuses tokens that do not add up to the spoken words, naming the beat', () => {
    expect(() => mapWords(beat, tokens.slice(0, 4))).toThrow(/beat "hook".*3 words.*4/);
  });
});
