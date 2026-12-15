// The allowance beat (ticket 02): the recorded budget period sheet, and the
// recorder's checks on it.
import { describe, expect, it } from 'vitest';
import { checkNoWrites, checkPeriodSheet } from '../scripts/record/figures.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { CAPTION_BAND, onPhone, SAFE, through } from '../src/timeline/camera.js';
import script from '../script.json';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

// The voiced fixture's streak beat runs 507-576; here it is the allowance beat.
const scripted = {
  ...voiced,
  beats: voiced.beats.map((b) => (b.id === 'streak' ? { ...b, shot: 'period-sheet', segment: undefined, buddy: 'stand' } : b)),
};
const sheet = shots['period-sheet'];
const build = (manifest = sheet) => buildTimeline({ script: scripted, voice, shots: { ...shots, 'period-sheet': manifest } });
const onCanvas = (view, { x, y, width, height }) => {
  const a = through(view, onPhone(sheet, { x, y }));
  const b = through(view, onPhone(sheet, { x: x + width, y: y + height }));
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
};

describe('the allowance beat', () => {
  it('is the period sheet in the real script, no longer a placeholder', () => {
    expect(script.beats.find((b) => b.id === 'allowance').shot).toBe('period-sheet');
    const { shots: placed } = build();
    expect(placed.filter((s) => s.beatId === 'streak').map((s) => s.shot)).toEqual(['period-sheet']);
  });

  it('plays it no faster than 1.5×, tapping Month, then Days, then Allowance', () => {
    const timeline = build();
    expect(timeline.shots.find((s) => s.shot === 'period-sheet').rate).toBeLessThanOrEqual(1.5);
    expect(timeline.taps.filter((t) => t.beatId === 'streak').map((t) => t.target)).toEqual(['Month', 'Days', 'Allowance']);
  });

  it('zooms so the pill and the line are inside the safe area, above the captions', () => {
    const timeline = build();
    const zoom = timeline.zooms.find((z) => z.target === 'periodModes');
    const [first] = timeline.taps.filter((t) => t.beatId === 'streak');
    expect(zoom.endFrame).toBeLessThanOrEqual(first.frame);
    for (const name of ['pill', 'allowanceLine']) {
      const box = onCanvas(zoom.view, sheet.boxes[name]);
      expect(box.left).toBeGreaterThanOrEqual(SAFE.left - 1e-6);
      expect(box.right).toBeLessThanOrEqual(SAFE.right + 1e-6);
      expect(box.top).toBeGreaterThanOrEqual(SAFE.top);
      expect(box.bottom).toBeLessThan(CAPTION_BAND.top);
    }
  });

  it('gives the Allowance tab a review still, on the held end of the shot', () => {
    const timeline = build();
    const shot = timeline.shots.find((s) => s.shot === 'period-sheet');
    expect(reviewFrames(timeline).find((s) => s.name === '05-streak').frame).toBe(shot.endFrame - 1);
  });

  it('is refused without the recording, naming the beat', () => {
    const { 'period-sheet': gone, ...rest } = shots;
    expect(() => buildTimeline({ script: scripted, voice, shots: rest })).toThrow(/beat "streak".*"period-sheet"/);
  });
});

describe('the Buddy on the allowance beat', () => {
  // A box low enough to reach where the Buddy stands, outside the zoomed one.
  const low = { x: 80, y: 2250, width: 400, height: 100 };
  const rows = [
    ['pill', /beat "streak".*Buddy.*the pill/],
    ['allowanceLine', /beat "streak".*Buddy.*the Allowance line/],
  ];

  it.each(rows)('is refused when it would cover the %s', (name, message) => {
    expect(() => build({ ...sheet, boxes: { ...sheet.boxes, [name]: low } })).toThrow(message);
  });

  it('stands clear of both', () => {
    const timeline = build();
    const zoom = timeline.zooms.find((z) => z.target === 'periodModes');
    const pose = timeline.buddy[timeline.shots.find((s) => s.shot === 'period-sheet').endFrame - 1];
    const top = pose.y - (pose.width * 791) / 816;
    for (const name of ['pill', 'allowanceLine']) expect(onCanvas(zoom.view, sheet.boxes[name]).bottom).toBeLessThan(top);
  });
});

describe('the recorded period sheet', () => {
  const onScreen = { pressed: 'Allowance', line: 'One lump sum, spread over several months.' };

  it('is accepted on the Allowance tab with the app’s line', () => {
    expect(() => checkPeriodSheet(onScreen)).not.toThrow();
  });

  it.each([
    ['another line', { ...onScreen, line: 'Runs for as many days as you pick, like a fortnight.' }],
    ['no line', { ...onScreen, line: undefined }],
    ['another tab', { ...onScreen, pressed: 'Days' }],
  ])('is refused with %s', (_, seen) => {
    expect(() => checkPeriodSheet(seen)).toThrow(/period-sheet/);
  });
});

describe('a shot that must change nothing', () => {
  const sent = (method) => [{ method: 'GET', url: 'http://app/api/period' }, { method, url: 'http://app/api/period/mode' }];

  it.each(['GET', 'HEAD', 'OPTIONS'])('lets a %s through', (method) => {
    expect(() => checkNoWrites('period-sheet', sent(method))).not.toThrow();
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('fails the run on a %s, naming the request', (method) => {
    expect(() => checkNoWrites('period-sheet', sent(method))).toThrow(`period-sheet: the shot sent ${method} /api/period/mode`);
  });
});
