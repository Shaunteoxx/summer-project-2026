import { describe, expect, it } from 'vitest';
import { reviewFrames } from '../src/review/reviewFrames.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import notifications from './fixtures/notifications.json';
import script from './fixtures/script.json';
import shots from './fixtures/shots.json';

// The fixture script, with its streak beat (540-630) turned into the banners'.
const pinging = {
  ...script,
  beats: script.beats.map((b) => (b.id === 'streak' ? { ...b, id: 'notifications', shot: 'banners', segment: undefined } : b)),
};
const build = (messages = notifications, manifests = shots) =>
  buildTimeline({ script: pinging, shots: manifests, notifications: messages });
const morning = (changes) => ({ ...notifications, morning: { ...notifications.morning, ...changes } });

describe('the notification banners', () => {
  it("hold exactly the server's words, the morning's then the night's", () => {
    expect(build().banners.map(({ beatId, time, title, body }) => ({ beatId, time, title, body }))).toEqual([
      { beatId: 'notifications', time: 'morning', ...notifications.morning },
      { beatId: 'notifications', time: 'night', ...notifications.night },
    ]);
  });

  it('drop in one after the other and stay to the end of the beat', () => {
    expect(build().banners.map((b) => [b.startFrame, b.endFrame])).toEqual([
      [540, 630],
      [585, 630],
    ]);
  });

  it('show money as the server wrote it', () => {
    const title = '$1,234.50 past this month\'s budget';
    expect(build(morning({ title })).banners[0].title).toBe(title);
  });

  it('are not there when no beat asks for them', () => {
    expect(buildTimeline({ script, shots, notifications }).banners).toEqual([]);
  });

  it('wait, like the recordings, until something has been recorded', () => {
    expect(buildTimeline({ script: pinging }).banners).toEqual([]);
  });

  it.each([
    ['no response', undefined],
    ['a saved file that is not there', null],
    ['no night message', { morning: notifications.morning }],
    ['a blank text', morning({ body: '  ' })],
    ['a list for a title', morning({ title: ['$22.50'] })],
  ])('are refused with %s, naming the beat', (_, messages) => {
    expect(() => buildTimeline({ script: pinging, shots, notifications: messages })).toThrow(
      /beat "notifications".*npm run record/
    );
  });

  it.each([
    ['text', { body: 'Nothing was logged yesterday; add anything you spent and this will update. '.repeat(2) }],
    ['title', { title: '$22.50 to spend today, and more besides, '.repeat(3) }],
    ['text', { body: 'W'.repeat(60) }],
  ])('refuse a %s too long for two lines rather than cut it', (part, changes) => {
    expect(() => build(morning(changes))).toThrow(new RegExp(`beat "notifications".*morning ${part}.*two lines`));
  });

  it('have a review still each: the morning one alone, then both', () => {
    const frames = Object.fromEntries(reviewFrames(build()).map((s) => [s.name, s.frame]));
    expect(frames['05-banner-morning']).toBeGreaterThanOrEqual(560);
    expect(frames['05-banner-morning']).toBeLessThan(585);
    expect(frames['05-banner-night']).toBeGreaterThanOrEqual(605);
    expect(frames['05-banner-night']).toBeLessThan(630);
    expect(Object.keys(frames)).not.toContain('05-notifications');
  });
});
