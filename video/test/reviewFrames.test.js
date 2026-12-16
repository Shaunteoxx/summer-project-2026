import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import script from './fixtures/script.json';
import shots from './fixtures/shots.json';

// The fixture script's beats: hook 0-90, number 90-180, kopi 180-360,
// tomorrow 360-540, streak 540-630, end 630-750.
const timeline = buildTimeline({ script, shots });
const frames = Object.fromEntries(reviewFrames(timeline).map(({ name, frame }) => [name, frame]));

describe('the review stills', () => {
  it("are the video's key moments, in order", () => {
    expect(reviewFrames(timeline).map(({ name }) => name)).toEqual([
      '01-hook',
      '02-today-zoom',
      '03-kopi-toss',
      '03-after-kopi',
      '04-gain',
      '05-bronze',
      '06-end-card',
    ]);
  });

  it('take the hook from the middle of its beat', () => {
    expect(frames['01-hook']).toBe(45);
  });

  it('take the zoom once it has arrived', () => {
    const zoom = timeline.zooms.find((z) => z.target === 'remainingLine');
    expect(frames['02-today-zoom']).toBeGreaterThanOrEqual(zoom.endFrame);
    expect(frames['02-today-zoom']).toBeLessThan(180);
  });

  it('take the kopi toss with the cup in the air between the hand and the phone', () => {
    const pose = timeline.buddy[frames['03-kopi-toss']];
    const lastHeld = timeline.buddy.findLastIndex((p) => p?.cup?.held);
    expect(frames['03-kopi-toss']).toBeGreaterThan(lastHeld);
    expect(pose.cup).toBeDefined();
    expect(pose.cup.held).toBeUndefined();
    // Not yet in the phone: the cup is still full size or shrinking, above the tap.
    expect(timeline.buddy[frames['03-kopi-toss'] + 1]?.cup).toBeDefined();
  });

  it('take the last frame of the kopi beat, with the lower figures', () => {
    expect(frames['03-after-kopi']).toBe(359);
  });

  it('take the "+$" once it has appeared', () => {
    expect(frames['04-gain']).toBeGreaterThanOrEqual(timeline.countUp.gainFrame + 8);
    expect(frames['04-gain']).toBeLessThan(540 - 5);
  });

  it('take the Bronze badge once it has landed', () => {
    const badge = timeline.cues.find((c) => c.type === 'impact').frame;
    expect(frames['05-bronze']).toBeGreaterThan(badge + 10);
    expect(frames['05-bronze']).toBeLessThan(630);
  });

  it('take the end card with everything on it', () => {
    expect(frames['06-end-card']).toBeGreaterThanOrEqual(630 + 19);
    expect(frames['06-end-card']).toBeLessThan(750);
  });

  it('are refused when a moment is not in the timeline', () => {
    expect(() => reviewFrames(buildTimeline({ script }))).toThrow(/02-today-zoom/);
  });
});
