import { describe, expect, it } from 'vitest';
import { checkLeaderboard } from '../scripts/record/figures.js';
import { REST_BOX } from '../src/buddy/art.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { CAPTION_BAND, cameraAt, onPhone, REST, SAFE, through } from '../src/timeline/camera.js';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

// The voiced fixture's streak beat runs 507-576 and the end beat 576-690. Its
// D+1 badge segment acts for 60 frames, with the badge on clip frame 18.
const script = {
  ...voiced,
  beats: voiced.beats.map((b) => (b.id === 'streak' ? { ...b, shot: 'friends', segment: undefined } : b)),
};
const friends = {
  clip: 'generated/shots/friends.mp4',
  durationInFrames: 60,
  actionFrames: 0,
  width: 1170,
  height: 2532,
  taps: [],
  boxes: { leaderboard: { x: 0, y: 700, width: 1170, height: 730 } },
};
const recorded = { ...shots, friends };
const build = (manifests = recorded) => buildTimeline({ script, voice, shots: manifests });
const inFriendsBeat = (timeline) =>
  timeline.shots
    .filter((s) => s.beatId === 'streak')
    .map((s) => [s.shot, s.startFrame, s.endFrame, s.from, s.to, s.rate]);
const acting = (actionFrames) => ({
  ...recorded,
  'home-d1': {
    ...shots['home-d1'],
    segments: { ...shots['home-d1'].segments, badge: { from: 0, to: 105, actionFrames } },
  },
});

describe('the friends beat', () => {
  it('plays the D+1 badge segment, then holds the leaderboard for at least 1 s', () => {
    expect(inFriendsBeat(build())).toEqual([
      ['home-d1', 507, 567, 0, 60, 1],
      ['friends', 567, 597, 0, 30, 1],
    ]);
    // It runs into the end beat, whose visuals wait.
    expect(build().beats.find((b) => b.id === 'end').showFrom).toBe(597);
  });

  it('plays faster when the badge and the leaderboard do not fit', () => {
    const [badge, board] = inFriendsBeat(build(acting(90)));
    expect(badge.slice(0, 3)).toEqual(['home-d1', 507, 582]);
    expect(board.slice(0, 3)).toEqual(['friends', 582, 606]);
    expect(badge[5]).toBeCloseTo(120 / 99, 10);
  });

  it('keeps the Bronze impact, and gives the badge and the leaderboard a review still each', () => {
    const timeline = build();
    const still = Object.fromEntries(reviewFrames(timeline).map((s) => [s.name, s.frame]));
    expect(timeline.cues.find((c) => c.type === 'impact').frame).toBe(507 + 18);
    expect(still['05-bronze']).toBeGreaterThan(525);
    expect(still['05-bronze']).toBeLessThan(567);
    expect(still['05-leaderboard']).toBe(596);
  });

  it('whooshes on the cut from the streak to the leaderboard', () => {
    expect(build().cues.filter((c) => c.type === 'whoosh').map((c) => c.frame)).toContain(567);
  });

  it('zooms to the leaderboard, inside the safe area and above 850, clear of the captions', () => {
    const zoom = build().zooms.find((z) => z.target === 'leaderboard');
    const { x, y, width, height } = friends.boxes.leaderboard;
    const topLeft = through(zoom.view, onPhone(friends, { x, y }));
    const bottomRight = through(zoom.view, onPhone(friends, { x: x + width, y: y + height }));
    expect(topLeft.x).toBeGreaterThanOrEqual(SAFE.left - 1e-6);
    expect(bottomRight.x).toBeLessThanOrEqual(SAFE.right + 1e-6);
    expect(topLeft.y).toBeGreaterThanOrEqual(SAFE.top);
    expect(bottomRight.y).toBeLessThanOrEqual(850 + 1e-6);
    expect(850).toBeLessThan(CAPTION_BAND.top);
  });

  // Its "All-Time Savings Rate" line sits at the top of the screen.
  it('cuts to the whole Friends screen for half a second before pushing in', () => {
    const { zooms } = build();
    expect(cameraAt(zooms, 567)).toEqual(REST);
    expect(cameraAt(zooms, 582)).toEqual(REST);
    expect(cameraAt(zooms, 596).scale).toBeGreaterThan(1.3);
  });

  it('is refused without the leaderboard recording, or the badge to open on, naming the beat', () => {
    expect(() => build(shots)).toThrow(/beat "streak".*"friends"/);
    const { 'home-d1': _, ...noBadge } = recorded;
    expect(() => build({ ...noBadge })).toThrow(/beat "tomorrow"|beat "streak".*"home-d1"/);
    expect(() => build({ ...recorded, 'home-d1': { ...shots['home-d1'], segments: { countUp: shots['home-d1'].segments.countUp } } })).toThrow(
      /beat "streak".*segment "badge"/,
    );
  });
});

// The Buddy stands beside the phone, and its talking bounce lifts it.
describe('the Buddy in the friends beat', () => {
  // Every line at its loudest, so every bounce is the highest it goes.
  const shouted = {
    ...voice,
    lines: Object.fromEntries(
      Object.entries(voice.lines).map(([id, line]) => [id, { ...line, loudness: Array(Math.round(line.seconds * 30)).fill(1) }]),
    ),
  };

  it.each([
    ['home-d1', 'streakCount'],
    ['friends', 'leaderboard'],
  ])('is placed through the %s zoom, without covering its "%s"', (shot, target) => {
    const timeline = buildTimeline({ script, voice: shouted, shots: recorded });
    const { view } = timeline.zooms.find((z) => z.target === target && z.beatId === 'streak');
    const manifest = recorded[shot];
    const { x, y, width, height } = manifest.boxes[target];
    const bottom = through(view, onPhone(manifest, { x: x + width, y: y + height })).y;
    // The highest it reaches anywhere: a line can still be running over this zoom.
    const tops = timeline.buddy.map((p) => p.y - (p.width * REST_BOX.height) / REST_BOX.width - p.bounce);
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(bottom);
  });
});

describe('the recorded leaderboard', () => {
  const board = [
    { username: 'priya', percentageSaved: 42, isMe: false },
    { username: 'weiling', percentageSaved: 0, isMe: true },
  ];
  const onScreen = [
    { rank: '1', name: 'priya', you: false, rate: '42%' },
    { rank: '2', name: 'weiling', you: true, rate: '0%' },
  ];

  it('is accepted when it reads as the app answered', () => {
    expect(() => checkLeaderboard(onScreen, board)).not.toThrow();
  });

  it.each([
    ['another rate', [{ ...onScreen[0], rate: '41%' }, onScreen[1]]],
    ['a rounded rate', [{ ...onScreen[0], rate: '40%' }, onScreen[1]]],
    ['another name', [{ ...onScreen[0], name: 'priy…' }, onScreen[1]]],
    ['another order', [onScreen[1], onScreen[0]]],
    ['a row missing', [onScreen[0]]],
    ['"You" on the wrong row', [{ ...onScreen[0], you: true }, onScreen[1]]],
  ])('is refused with %s', (_, rows) => {
    expect(() => checkLeaderboard(rows, board)).toThrow(/friends/);
  });
});
