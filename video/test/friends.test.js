import { describe, expect, it } from 'vitest';
import { checkLeaderboard } from '../scripts/record/figures.js';
import { REST_BOX } from '../src/buddy/art.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { CAPTION_BAND, onPhone, SAFE, through } from '../src/timeline/camera.js';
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
  boxes: {
    leaderboardHeading: { x: 48, y: 800, width: 1074, height: 40 },
    leaderboard: { x: 48, y: 862, width: 1074, height: 748 },
    leaderboardRow1: { x: 48, y: 862, width: 1074, height: 187 },
    leaderboardRow2: { x: 48, y: 1048, width: 1074, height: 190 },
    leaderboardRow3: { x: 48, y: 1237, width: 1074, height: 190 },
    leaderboardRow4: { x: 48, y: 1426, width: 1074, height: 184 },
  },
  figures: {
    day: 'D+1',
    leaderboard: ['maegan', 'shaun', 'junhao', 'weiling'].map((name, i) => ({ rank: String(i + 1), name, you: i === 3 })),
  },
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

  it('shows the heading and the three friends’ rows as a card, without Wei Ling’s row', () => {
    const timeline = build();
    const [card, ...others] = timeline.cards;
    expect(others).toEqual([]);
    expect(card).toMatchObject({ beatId: 'streak', shot: 'friends', startFrame: 567, endFrame: 597 });
    const { source, at } = card;
    // from the heading down to where Wei Ling's row starts, the screen's full width
    expect(source.y).toBeLessThanOrEqual(800);
    expect(source.y + source.height).toBeGreaterThan(1237 + 180);
    expect(source.y + source.height).toBeLessThanOrEqual(1426);
    expect([source.x, source.width]).toEqual([0, 1170]);
    // drawn in its own shape, larger than on the phone, in the safe area and clear of the captions
    expect(at.width / at.height).toBeCloseTo(source.width / source.height, 6);
    expect(at.width / source.width).toBeGreaterThan(1.3 * (onPhone(friends, { x: 1, y: 0 }).x - onPhone(friends, { x: 0, y: 0 }).x));
    expect(at.left).toBeGreaterThanOrEqual(SAFE.left);
    expect(at.left + at.width).toBeLessThanOrEqual(SAFE.right);
    expect(at.top).toBeGreaterThanOrEqual(SAFE.top);
    expect(at.top + at.height).toBeLessThanOrEqual(850);
    expect(850).toBeLessThan(CAPTION_BAND.top);
    // and the camera stays out of it
    expect(timeline.zooms.filter((z) => z.shot === 'friends')).toEqual([]);
  });

  it.each([
    ['no heading box', { boxes: { ...friends.boxes, leaderboardHeading: undefined } }, /"leaderboardHeading"/],
    ['a row without its box', { boxes: { ...friends.boxes, leaderboardRow2: undefined } }, /"leaderboardRow2"/],
    [
      'Wei Ling above a friend',
      { figures: { leaderboard: friends.figures.leaderboard.map((row, i) => ({ ...row, you: i === 1 })) } },
      /Wei Ling's row/,
    ],
  ])('is refused with %s', (_, changes, message) => {
    expect(() => build({ ...recorded, friends: { ...friends, ...changes } })).toThrow(message);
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

  // The highest it reaches in the beat: a line can still be running over the figure.
  const highest = ({ buddy, beats }) =>
    Math.min(...buddy.slice(beats.find((b) => b.id === 'streak').showFrom, beats.find((b) => b.id === 'end').showFrom).map((p) => p.y - (p.width * REST_BOX.height) / REST_BOX.width - p.bounce));
  const timeline = buildTimeline({ script, voice: shouted, shots: recorded });

  it('does not cover the streak it is zoomed to', () => {
    const { view } = timeline.zooms.find((z) => z.target === 'streakCount' && z.beatId === 'streak');
    const { x, y, width, height } = recorded['home-d1'].boxes.streakCount;
    const bottom = through(view, onPhone(recorded['home-d1'], { x: x + width, y: y + height })).y;
    expect(highest(timeline)).toBeGreaterThanOrEqual(bottom);
  });

  it('does not cover the friends’ rows on their card', () => {
    const { at } = timeline.cards[0];
    expect(highest(timeline)).toBeGreaterThanOrEqual(at.top + at.height);
  });
});

describe('the recorded leaderboard', () => {
  const board = [
    { username: 'maegan', percentageSaved: 42, isMe: false },
    { username: 'weiling', percentageSaved: 0, isMe: true },
  ];
  const onScreen = [
    { rank: '1', name: 'maegan', you: false, rate: '42%' },
    { rank: '2', name: 'weiling', you: true, rate: '0%' },
  ];

  it('is accepted when it reads as the app answered', () => {
    expect(() => checkLeaderboard(onScreen, board)).not.toThrow();
  });

  it.each([
    ['another rate', [{ ...onScreen[0], rate: '41%' }, onScreen[1]]],
    ['a rounded rate', [{ ...onScreen[0], rate: '40%' }, onScreen[1]]],
    ['another name', [{ ...onScreen[0], name: 'maeg…' }, onScreen[1]]],
    ['another order', [onScreen[1], onScreen[0]]],
    ['a row missing', [onScreen[0]]],
    ['"You" on the wrong row', [{ ...onScreen[0], you: true }, onScreen[1]]],
  ])('is refused with %s', (_, rows) => {
    expect(() => checkLeaderboard(rows, board)).toThrow(/friends/);
  });
});
