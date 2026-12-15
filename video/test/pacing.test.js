import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

// The voiced fixture's beats: hook 0-99, number 99-189, kopi 189-318,
// tomorrow 318-507, streak 507-576, end 576-690.
const acting = (name, frames, manifests = shots) => ({
  ...manifests,
  [name]: { ...manifests[name], actionFrames: frames, durationInFrames: Math.max(frames, manifests[name].durationInFrames) },
});
const build = (manifests = shots, script = voiced, lines = voice) =>
  buildTimeline({ script, voice: lines, shots: manifests });
const shot = (timeline, id) => timeline.shots.find((s) => s.beatId === id);
const beat = (timeline, id) => timeline.beats.find((b) => b.id === id);
const shown = (timeline, id) => [beat(timeline, id).showFrom, beat(timeline, id).showTo];

describe('an app action longer than its beat', () => {
  it('plays on under the next line, whose visuals start when it ends', () => {
    const timeline = build(acting('log-kopi', 150));
    expect([shot(timeline, 'kopi').startFrame, shot(timeline, 'kopi').endFrame, shot(timeline, 'kopi').rate]).toEqual([189, 339, 1]);
    expect(shown(timeline, 'kopi')).toEqual([189, 339]);
    expect(shown(timeline, 'tomorrow')).toEqual([339, 507]);
    expect(shot(timeline, 'tomorrow').startFrame).toBe(339);
  });

  it('leaves the lines and the total where they were', () => {
    const timeline = build(acting('log-kopi', 200));
    expect(beat(timeline, 'tomorrow').voice.startFrame).toBe(321);
    expect(timeline.beats.map((b) => b.startFrame)).toEqual([0, 99, 189, 318, 507, 576]);
    // The end beat holds 1 s after the Buddy lands, so it is 139 frames, not 114.
    expect(timeline.durationInFrames).toBe(715);
  });

  it('overlaps by at most 1 s, then plays at the lowest rate that fits', () => {
    // 129 frames of beat and 30 of the next
    expect(shot(build(acting('log-kopi', 159)), 'kopi')).toMatchObject({ rate: 1, endFrame: 348 });
    const faster = shot(build(acting('log-kopi', 200)), 'kopi');
    expect(faster.rate).toBeCloseTo(200 / 159, 10);
    expect(faster).toMatchObject({ endFrame: 348, to: 200 });
  });

  // A 4.1 s line: 132 frames of beat, 162 of room, so 243 is exactly 1.5×.
  const kopiLine = { ...voice, lines: { ...voice.lines, kopi: { ...voice.lines.kopi, seconds: 4.1 } } };

  it('allows exactly 1.5×', () => {
    expect(shot(build(acting('log-kopi', 243), voiced, kopiLine), 'kopi').rate).toBe(1.5);
  });

  it('is refused past 1.5×, naming the beat, the action and the room', () => {
    expect(() => build(acting('log-kopi', 244), voiced, kopiLine)).toThrow(/beat "kopi".*8\.13 s.*5\.40 s/);
  });

  it('delays the next action, which then has that much less room', () => {
    const timeline = build(acting('log-kopi', 150, acting('home-d', 120)));
    expect(shot(timeline, 'number')).toMatchObject({ startFrame: 99, endFrame: 219, rate: 1 });
    expect(shot(timeline, 'kopi').startFrame).toBe(219);
    expect(shot(timeline, 'kopi').rate).toBeCloseTo(150 / 129, 10);
    expect(shot(timeline, 'kopi').endFrame).toBe(348);
  });

  it('has no next line to run into on the last beat', () => {
    const script = { ...voiced, beats: voiced.beats.map((b) => (b.id === 'end' ? { ...b, shot: 'home-d', buddy: 'stand' } : b)) };
    const faster = shot(build(acting('home-d', 150), script), 'end');
    expect(faster).toMatchObject({ endFrame: 690 });
    expect(faster.rate).toBeCloseTo(150 / 114, 10);
    expect(() => build(acting('home-d', 172), script)).toThrow(/beat "end"/);
  });

  it('moves the next beat’s placeholder, hook or end card too', () => {
    const script = { ...voiced, beats: voiced.beats.map((b) => (b.id === 'tomorrow' ? { ...b, shot: 'period-sheet', segment: undefined } : b)) };
    const timeline = build(acting('log-kopi', 150), script);
    expect(shown(timeline, 'tomorrow')).toEqual([339, 507]);
  });
});

describe('what follows the faster, later picture', () => {
  const timeline = build(acting('log-kopi', 200));

  it('taps land on the frame the clip shows them', () => {
    // clip frame 99 at 200/159 is 78.7 video frames in
    expect(timeline.taps.find((t) => t.target === 'save').frame).toBe(189 + 79);
    expect(timeline.taps).toHaveLength(9);
  });

  it('the cut’s whoosh waits for the picture', () => {
    expect(timeline.cues.filter((c) => c.type === 'whoosh').map((c) => c.frame)).toContain(348);
  });

  it('the count-up still shows its gain before the beat ends', () => {
    // kopi overlaps tomorrow by 1 s, and tomorrow is only 78 frames
    const lines = { ...voice, lines: { ...voice.lines, tomorrow: { ...voice.lines.tomorrow, seconds: 2.3 }, streak: { ...voice.lines.streak, seconds: 5.7 } } };
    const { countUp } = build(acting('log-kopi', 200), voiced, lines);
    expect([countUp.startFrame, countUp.endFrame]).toEqual([348, 396]);
    expect(countUp.countStartFrame).toBeGreaterThanOrEqual(countUp.startFrame);
    expect(countUp.countEndFrame).toBeGreaterThan(countUp.countStartFrame);
    expect(countUp.gainFrame).toBeGreaterThanOrEqual(countUp.countEndFrame);
    // its 8-frame pop is done before the 5-frame fade out
    expect(countUp.gainFrame + 8).toBeLessThanOrEqual(countUp.endFrame - 5);
  });
});

describe('a beat that names a segment', () => {
  it('plays that part of the clip', () => {
    const manifests = {
      ...shots,
      'home-d1': { ...shots['home-d1'], badgeFrame: 30, segments: { ...shots['home-d1'].segments, badge: { from: 12, to: 105, actionFrames: 60 } } },
    };
    const timeline = build(manifests);
    expect(shot(timeline, 'tomorrow')).toMatchObject({ from: 0, to: 1 });
    expect(shot(timeline, 'streak')).toMatchObject({ from: 12, to: 81 });
    expect(timeline.cues.find((c) => c.type === 'impact').frame).toBe(507 + 18);
  });

  it('is refused when the recording lacks it, naming the beat', () => {
    const manifests = { ...shots, 'home-d1': { ...shots['home-d1'], segments: {} } };
    expect(() => build(manifests)).toThrow(/beat "tomorrow".*segment "countUp".*npm run record/);
  });
});

describe('the review stills with beats not yet recorded', () => {
  it('show each placeholder, and no Bronze badge the video never plays', () => {
    const script = { ...voiced, beats: voiced.beats.map((b) => (b.id === 'streak' ? { ...b, shot: 'period-sheet', segment: undefined } : b)) };
    const names = reviewFrames(build(shots, script)).map((s) => s.name);
    expect(names).toContain('05-streak');
    expect(names).not.toContain('05-bronze');
  });
});
