import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextPass, parseEbur128 } from '../scripts/music/loudness.mjs';
import { soundNote } from '../scripts/music/soundNote.mjs';

const summary = (i, peak) => `
[Parsed_ebur128_0] t: 0.4 TARGET:-23 LUFS M: -70.0 S: -70.0 I: -70.0 LUFS LRA: 0.0 LU TPK: -9 -9 dBFS
[Parsed_ebur128_0] Summary:

  Integrated loudness:
    I:         ${i} LUFS
    Threshold: -35.9 LUFS

  True peak:
    Peak:       ${peak} dBFS
`;

describe('the loudness passes', () => {
  it('read the summary ffmpeg prints, not its running figures', () => {
    expect(parseEbur128(summary(-25.3, -5.6))).toEqual({ lufs: -25.3, truePeak: -5.6 });
  });

  it('refuse output with no summary', () => {
    expect(() => parseEbur128('No such file')).toThrow(/loudness/);
  });

  const start = { gainDb: 0, ceilingDb: -2.5 };

  it('stop once -14 LUFS within half a LU, with true peak at or below -1.5', () => {
    expect(nextPass(start, { lufs: -14.5, truePeak: -1.5 })).toBeNull();
    expect(nextPass(start, { lufs: -13.5, truePeak: -3 })).toBeNull();
  });

  it('add the missing loudness as gain', () => {
    expect(nextPass(start, { lufs: -25, truePeak: -6 })).toEqual({ gainDb: 11, ceilingDb: -2.5 });
    expect(nextPass({ gainDb: 12, ceilingDb: -2.5 }, { lufs: -13, truePeak: -2 })).toEqual({ gainDb: 11, ceilingDb: -2.5 });
  });

  it('lower the limiter when the true peak is over', () => {
    const next = nextPass(start, { lufs: -14, truePeak: -0.8 });
    expect(next.gainDb).toBe(0);
    expect(next.ceilingDb).toBeLessThanOrEqual(-3.2);
  });
});

describe('the sound note', () => {
  const licences = readFileSync(new URL('../public/sfx/LICENSES.md', import.meta.url), 'utf8');
  const cue = (file) => ({ file });
  const input = {
    licences,
    cues: [cue('sfx/kit/whoosh.ogg'), cue('sfx/kit/whoosh.ogg'), cue('sfx/click/kenney-interface-click-001.ogg')],
    track: {
      id: '130',
      title: 'Tech House vibes',
      artist: 'Alejandro Magaña (A. M.)',
      page: 'https://mixkit.co/free-stock-music/electronica/',
    },
    music: { startSeconds: 1.25, cutErrorsMs: [0, 41] },
    exports: [
      { name: 'promo-master.mp4', lufs: -14.1, truePeak: -1.9, mono: { lufs: -14.4, truePeak: -2.1 } },
    ],
  };

  it('lists each sound once, with its source and licence', () => {
    const note = soundNote(input);
    expect(note.match(/kit\/whoosh\.ogg/g)).toHaveLength(1);
    expect(note).toMatch(/kit\/whoosh\.ogg.*qubodup.*CC0.*https:\/\/freesound\.org\/people\/qubodup\/sounds\/60013\//);
    expect(note).toMatch(/kenney-interface-click-001\.ogg.*Kenney.*CC0.*https:\/\/kenney\.nl\/assets\/interface-sounds/);
  });

  it('refuses a sound with no licence on record', () => {
    expect(() => soundNote({ ...input, cues: [cue('sfx/kit/mystery.ogg')] })).toThrow(/mystery\.ogg.*licence/);
  });

  it('gives the music, its source and licence, and the cut-to-beat error', () => {
    const note = soundNote(input);
    expect(note).toContain('"Tech House vibes" by Alejandro Magaña (A. M.), Mixkit #130');
    expect(note).toContain('Mixkit Stock Music Free License');
    expect(note).toContain('https://mixkit.co/free-stock-music/electronica/');
    expect(note).toContain('0 ms, 41 ms');
  });

  it('says whether the licence page was rechecked, and when', () => {
    expect(soundNote(input)).toContain('NOT YET RECHECKED');
    const rechecked = soundNote({ ...input, track: { ...input.track, licenceChecked: '2026-12-20' } });
    expect(rechecked).toContain('rechecked on 2026-12-20');
    expect(rechecked).not.toContain('NOT YET');
  });

  it('records each export’s measured numbers, stereo and mono', () => {
    expect(soundNote(input)).toMatch(/promo-master\.mp4.*-14\.1 LUFS.*-1\.9 dBTP.*mono.*-14\.4 LUFS.*-2\.1 dBTP/);
  });
});
