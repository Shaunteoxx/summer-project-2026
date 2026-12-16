import { describe, expect, it } from 'vitest';
import { checkRepeatRow } from '../scripts/record/figures.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { CAPTION_BAND, onPhone, SAFE, through } from '../src/timeline/camera.js';
import { dropAt } from '../src/timeline/pieces/drop.js';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

// The voiced fixture's streak beat runs 507-576; here it is the bills beat.
const script = {
  ...voiced,
  beats: voiced.beats.map((b) => (b.id === 'streak' ? { ...b, shot: 'phone-plan', segment: undefined } : b)),
};
const phonePlan = {
  clip: 'generated/shots/phone-plan.mp4',
  durationInFrames: 60,
  actionFrames: 0,
  width: 1170,
  height: 2532,
  taps: [],
  surface: 'rgb(34, 34, 36)',
  boxes: { phonePlanRow: { x: 0, y: 700, width: 1170, height: 195 } },
  figures: { day: 'D+1', name: 'Phone plan', amount: '−$12.00', badge: 'Monthly' },
};
const recorded = { ...shots, 'phone-plan': phonePlan };
const build = (manifests = recorded) => buildTimeline({ script, voice, shots: manifests });

// The row's box on the canvas, lifted `offset` clip px, through the beat's zoom.
const onCanvas = ({ zooms }, offset) => {
  const { view } = zooms.find((z) => z.target === 'phonePlanRow');
  const { x, y, width, height } = phonePlan.boxes.phonePlanRow;
  const at = (point) => through(view, onPhone(phonePlan, point));
  const top = at({ x, y: y - offset });
  const bottom = at({ x: x + width, y: y - offset + height });
  return { left: top.x, top: top.y, right: bottom.x, bottom: bottom.y };
};

describe('the bills beat', () => {
  it('pushes in on the recorded row, then drops it from above into its own place', () => {
    const timeline = build();
    const [drop, ...others] = timeline.drops;
    expect(others).toEqual([]);
    expect(drop).toMatchObject({
      beatId: 'streak',
      shot: 'phone-plan',
      box: phonePlan.boxes.phonePlanRow,
      surface: phonePlan.surface,
    });
    const zoom = timeline.zooms.find((z) => z.target === 'phonePlanRow');
    expect(drop.dropFrame).toBeGreaterThanOrEqual(zoom.endFrame);
    expect(drop.landFrame).toBeLessThan(drop.endFrame - 20);
    // Not in the list until it drops; lifted as it starts; home once landed.
    expect(dropAt(drop, drop.dropFrame - 1).opacity).toBe(0);
    expect(dropAt(drop, drop.dropFrame).offset).toBe(drop.lift);
    expect(drop.lift).toBeGreaterThan(phonePlan.boxes.phonePlanRow.height);
    expect(dropAt(drop, drop.landFrame)).toEqual({ offset: 0, opacity: 1, shadow: 0 });
  });

  it('keeps the whole drop inside the safe area and above the captions', () => {
    const timeline = build();
    const [drop] = timeline.drops;
    for (let frame = drop.dropFrame; frame <= drop.landFrame; frame += 1) {
      const box = onCanvas(timeline, dropAt(drop, frame).offset);
      expect(box.top).toBeGreaterThanOrEqual(SAFE.top);
      expect(box.left).toBeGreaterThanOrEqual(SAFE.left - 1e-6);
      expect(box.right).toBeLessThanOrEqual(SAFE.right + 1e-6);
      expect(box.bottom).toBeLessThan(CAPTION_BAND.top);
    }
  });

  it('is refused when the Buddy would cover where the row drops, from the start of the beat', () => {
    const tall = { ...recorded, 'phone-plan': { ...phonePlan, boxes: { phonePlanRow: { x: 0, y: 700, width: 1170, height: 600 } } } };
    const shown = build().beats.find((b) => b.id === 'streak').showFrom;
    expect(() => build(tall)).toThrow(new RegExp(`beat "streak": the Buddy would cover the Phone plan row on frame ${shown}`));
  });

  it('gives the landed row a review still', () => {
    const timeline = build();
    const still = reviewFrames(timeline).find((s) => s.name === '05-phone-plan');
    expect(still.frame).toBeGreaterThan(timeline.drops[0].landFrame);
    expect(still.frame).toBeLessThan(timeline.drops[0].endFrame);
  });

  it.each([
    ['no row box', { boxes: {} }, /"phonePlanRow"/],
    ['no colour to leave in its place', { surface: undefined }, /surface/],
    ['a row too high to be lifted on screen', { boxes: { phonePlanRow: { x: 0, y: 60, width: 1170, height: 195 } } }, /lift/],
  ])('is refused with %s', (_, changes, message) => {
    expect(() => build({ ...recorded, 'phone-plan': { ...phonePlan, ...changes } })).toThrow(message);
  });

  it('is refused without the recording, naming the beat', () => {
    expect(() => build(shots)).toThrow(/beat "streak".*"phone-plan"/);
  });
});

describe('the recorded Phone plan row', () => {
  const rule = { id: 'r1', frequency: 'monthly' };
  const entries = [{ description: 'Phone plan', amount: 12, type: 'expense', recurringId: 'r1' }];
  const onScreen = { name: 'Phone plan', amount: '−$12.00', badge: 'Monthly' };

  it('is accepted when it reads as the app answered', () => {
    expect(() => checkRepeatRow(onScreen, entries, [rule])).not.toThrow();
  });

  it.each([
    ['another name', { ...onScreen, name: 'Phone pl…' }, entries],
    ['another amount', { ...onScreen, amount: '−$12' }, entries],
    ['no badge', { ...onScreen, badge: undefined }, entries],
    ['another badge', { ...onScreen, badge: 'Repeats' }, entries],
    ['no entry from a rule', onScreen, [{ ...entries[0], recurringId: null }]],
    ['two entries', onScreen, [...entries, ...entries]],
  ])('is refused with %s', (_, row, answered) => {
    expect(() => checkRepeatRow(row, answered, [rule])).toThrow(/phone-plan/);
  });
});
