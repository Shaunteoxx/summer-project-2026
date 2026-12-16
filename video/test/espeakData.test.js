import { describe, expect, it } from 'vitest';
import { espeakDataDir } from '../scripts/voice/espeakData.js';

const short = '/tmp/espeak-ng-data-0.2.4';
const path = (length) => '/'.padEnd(length, 'a');

describe('where espeak reads its data from', () => {
  it('is the installed folder while its path fits espeak’s buffer', () => {
    expect(espeakDataDir(path(159), short)).toBe(path(159));
  });

  it.each([160, 220])('is the short copy from 160 characters: %i', (length) => {
    expect(espeakDataDir(path(length), short)).toBe(short);
  });

  it('counts bytes, not characters', () => {
    expect(espeakDataDir('/' + 'é'.repeat(80), short)).toBe(short);
  });
});
