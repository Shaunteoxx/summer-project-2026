import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { cameraAt } from '../src/timeline/camera.js';
import { countAt } from '../src/timeline/pieces/countUp.js';
import script from './fixtures/script.json';
import shots from './fixtures/shots.json';

// The fixture script's beats: hook 0-90, number 90-180, kopi 180-360,
// tomorrow 360-540, streak 540-630, end 630-750. The fixture manifests are a
// real recording's: 1170x2532 clips, the kopi's taps and the measured boxes.
const build = (manifests = shots) => buildTimeline({ script, shots: manifests });
const withShot = (name, changes) => ({ ...shots, [name]: { ...shots[name], ...changes } });

describe('tap ripples', () => {
  it('come from the logged taps, at their frame of the video', () => {
    expect(build().taps.map((t) => [t.beatId, t.target, t.frame])).toEqual([
      ['kopi', 'add', 189],
      ['kopi', 'amount', 210],
      ['kopi', '1', 221],
      ['kopi', '.', 227],
      ['kopi', '8', 233],
      ['kopi', '0', 239],
      ['kopi', 'use', 251],
      ['kopi', 'category', 266],
      ['kopi', 'save', 279],
    ]);
  });

  it('sit where the finger landed on the phone', () => {
    // The clip is drawn 597 wide from canvas (242, 234), before the camera moves.
    const k = 597 / 1170;
    const [add] = build().taps;
    expect(add.x).toBeCloseTo(242 + 1032 * k, 5);
    expect(add.y).toBeCloseTo(234 + 2376 * k, 5);
  });

  it('leave out a tap the beat never plays', () => {
    const late = { frame: 150, x: 1, y: 1, target: 'late' };
    const taps = [...shots['log-kopi'].taps, late];
    expect(build(withShot('log-kopi', { taps })).taps).toHaveLength(9);
  });

  it('are none when nothing has been recorded', () => {
    expect(buildTimeline({ script }).taps).toEqual([]);
  });
});

// What the viewer sees of a point at rest, once the camera has moved.
const seen = (view, { x, y }) => ({ x: view.x + view.scale * x, y: view.y + view.scale * y });
const k = 597 / 1170;
const corners = (box) => [
  { x: 242 + box.x * k, y: 234 + box.y * k },
  { x: 242 + (box.x + box.width) * k, y: 234 + (box.y + box.height) * k },
];
const seenBox = (zooms, frame, box) => {
  const [a, b] = corners(box).map((p) => seen(cameraAt(zooms, frame), p));
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
};
// Ticket 06's caption band and the 9:16 safe area.
const outsideBand = ({ top, bottom }) => bottom <= 1180 || top >= 1440;
const inSafeArea = ({ left, top, right, bottom }) => left >= 108 && right <= 972 && top >= 260 && bottom <= 1500;
const frames = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);

describe('zooms', () => {
  const { zooms } = build();
  const home = shots['home-d'].boxes;

  it('push in on each beat’s figure, and pan to keep the kopi taps clear', () => {
    expect(zooms.map((z) => [z.beatId, z.target, z.startFrame, z.endFrame])).toEqual([
      ['number', 'remainingLine', 108, 122],
      // pulls back before the cut, to be still by the first tap
      ['kopi', null, 175, 189],
      // once the save tap's ripple has gone
      ['kopi', 'homeHero', 291, 305],
      // back to the whole phone for the count-up
      ['tomorrow', null, 360, 374],
      ['streak', 'streakCount', 540, 554],
    ]);
  });

  it.each([
    ['remainingLine', 122, 'home-d', 447],
    ['homeHero', 305, 'log-kopi', 508],
    ['streakCount', 554, 'home-d1', 542],
  ])('centre the manifest’s %s box at one clip pixel per canvas pixel', (name, frame, shot, width) => {
    const box = seenBox(zooms, frame, shots[shot].boxes[name]);
    expect((box.left + box.right) / 2).toBeCloseTo(540, 5);
    expect((box.top + box.bottom) / 2).toBeCloseTo(760, 5);
    // no bigger than the clip was captured, so it stays sharp
    expect(box.right - box.left).toBeCloseTo(width, 5);
  });

  it('follow the box wherever the recording measured it', () => {
    const moved = build(withShot('home-d', { boxes: { ...home, remainingLine: { x: 300, y: 900, width: 200, height: 40 } } }));
    const box = seenBox(moved.zooms, 122, { x: 300, y: 900, width: 200, height: 40 });
    expect([(box.left + box.right) / 2, (box.top + box.bottom) / 2]).toEqual([540, 760].map((n) => expect.closeTo(n, 5)));
  });

  it.each([
    ['remainingLine', 'home-d', 108, 180],
    ['homeHero', 'log-kopi', 291, 360],
    ['streakCount', 'home-d1', 540, 630],
  ])('keep the %s clear of the captions on every frame', (name, shot, from, to) => {
    for (const frame of frames(from, to)) {
      expect(outsideBand(seenBox(zooms, frame, shots[shot].boxes[name])), `frame ${frame}`).toBe(true);
    }
  });

  it.each([
    ['remainingLine', 'home-d', 122, 180],
    ['homeHero', 'log-kopi', 305, 360],
    ['streakCount', 'home-d1', 554, 630],
  ])('keep the zoomed %s inside the safe area', (name, shot, from, to) => {
    for (const frame of frames(from, to)) {
      expect(inSafeArea(seenBox(zooms, frame, shots[shot].boxes[name])), `frame ${frame}`).toBe(true);
    }
  });

  it('keep every tapped control and its ripple clear of the captions', () => {
    const { taps, zooms } = build();
    for (const tap of taps) {
      for (const frame of frames(tap.frame, tap.frame + 12)) {
        const at = seen(cameraAt(zooms, frame), tap);
        // the ripple's radius, which also covers the biggest button tapped
        expect(at.y + 56, `${tap.target} at ${frame}`).toBeLessThanOrEqual(1180);
        expect(at.y - 56, `${tap.target} at ${frame}`).toBeGreaterThan(0);
        expect(at.x - 56).toBeGreaterThan(0);
        expect(at.x + 56).toBeLessThan(1080);
      }
    }
  });

  it('start at rest and never jump', () => {
    expect(cameraAt(zooms, 0)).toEqual({ scale: 1, x: 0, y: 0 });
    for (const frame of frames(1, 630)) {
      const [a, b] = [cameraAt(zooms, frame - 1), cameraAt(zooms, frame)];
      expect(Math.abs(b.scale - a.scale), `frame ${frame}`).toBeLessThan(0.3);
    }
  });

  it('refuse a manifest without the box a zoom needs, naming both', () => {
    const { remainingLine: _, ...boxes } = home;
    expect(() => build(withShot('home-d', { boxes }))).toThrow(/home-d.*remainingLine/);
  });

  it('refuse taps spread too far apart to fit above the captions', () => {
    const spread = [{ frame: 9, x: 500, y: 100, target: 'top' }, ...shots['log-kopi'].taps];
    expect(() => build(withShot('log-kopi', { taps: spread }))).toThrow(/log-kopi.*taps/);
  });

  it('are none when nothing has been recorded', () => {
    expect(buildTimeline({ script }).zooms).toEqual([]);
  });
});

describe('the count-up', () => {
  // D after the kopi has a budget of $20.91 (20.907…), D+1 one of $22.50.
  const budgets = (from, to) =>
    withShot('home-d1', {
      figures: { ...shots['home-d1'].figures, budget: to },
      previous: { ...shots['home-d1'].previous, budget: from },
    });

  it('runs on the beat that holds D+1’s first frame, from D’s budget to D+1’s', () => {
    expect(build().countUp).toEqual({
      beatId: 'tomorrow',
      startFrame: 360,
      endFrame: 540,
      countStartFrame: 378,
      countEndFrame: 408,
      gainFrame: 414,
      fromCents: 2091,
      toCents: 2250,
      fromText: '$20.91',
      toText: '$22.50',
      gainText: '+$1.59',
    });
  });

  it.each([
    [20.1, 20.4, '+$0.30'],
    [0.7, 0.8, '+$0.10'],
    // the difference of the figures as shown, not of the unrounded ones
    [20.905, 22.4951, '+$1.59'],
    [20, 1020, '+$1,000.00'],
  ])('works the gain out in whole cents: %s to %s is %s', (from, to, gain) => {
    expect(build(budgets(from, to)).countUp.gainText).toBe(gain);
  });

  it.each([
    [20.904, 20.9049],
    [22.5, 20.91],
  ])('refuses a story with no rise (%s to %s), so never a "+$-0.00"', (from, to) => {
    expect(() => build(budgets(from, to))).toThrow(/does not rise/);
  });

  it('refuses a recording with no figures to count between', () => {
    expect(() => build(withShot('home-d1', { previous: undefined }))).toThrow(/home-d1.*budget/);
  });

  it('starts on D’s figure, only climbs, and lands exactly on D+1’s', () => {
    const { countUp } = build();
    const shown = frames(360, 540).map((frame) => countAt(countUp, frame));
    expect(shown[0]).toBe('$20.91');
    expect(shown[378 - 360]).toBe('$20.91');
    expect(shown[408 - 360]).toBe('$22.50');
    expect(shown.at(-1)).toBe('$22.50');
    const cents = shown.map((text) => Number(text.replace(/[$.]/g, '')));
    expect(cents).toEqual([...cents].sort((a, b) => a - b));
  });

  it('is absent when nothing has been recorded', () => {
    expect(buildTimeline({ script }).countUp).toBeNull();
  });
});
