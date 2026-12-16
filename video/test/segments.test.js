import { describe, expect, it } from 'vitest';
import { d1Segments } from '../scripts/record/segments.js';

describe('the D+1 recording’s named moments', () => {
  it('are the held frame before the roll, and the roll through its badge', () => {
    expect(d1Segments({ durationInFrames: 96, actionFrames: 47 })).toEqual({
      countUp: { from: 0, to: 1, actionFrames: 0 },
      badge: { from: 0, to: 96, actionFrames: 47 },
    });
  });
});
