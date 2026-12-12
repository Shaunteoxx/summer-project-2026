import { describe, expect, it } from 'vitest';
import { toSrt } from '../src/captions/srt.js';

const page = (startFrame, endFrame, ...texts) => ({ startFrame, endFrame, words: texts.map((text) => ({ text })) });

describe('the SRT file', () => {
  it('numbers one cue per caption page, timed by its frames', () => {
    expect(toSrt([page(3, 45, 'POV:', "it's"), page(45, 100, 'the', '20th…')], 30)).toBe(
      "1\n00:00:00,100 --> 00:00:01,500\nPOV: it's\n\n2\n00:00:01,500 --> 00:00:03,333\nthe 20th…\n",
    );
  });

  it('counts minutes and hours', () => {
    expect(toSrt([page(1859, 108030, 'Link', 'in')], 30)).toContain('00:01:01,967 --> 01:00:01,000');
  });
});
