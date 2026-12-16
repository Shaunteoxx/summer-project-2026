// The Buddy rings a bell on each banner's drop and waves at the friend on top
// (ticket 09), and is checked against what both beats are about.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { soundNote } from '../scripts/music/soundNote.mjs';
import script from '../script.json';
import { ARMS, REST_BOX } from '../src/buddy/art.js';
import { BANNER } from '../src/timeline/banner.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { cameraAt, CAPTION_BAND, onPhone, SAFE, through } from '../src/timeline/camera.js';
import { drawingFrom, SPOTS } from '../src/timeline/pieces/actions.js';
import friends from './fixtures/friends.json';
import notifications from './fixtures/notifications.json';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

// The voiced fixture with a notifications beat before its streak beat, which is
// made the friends'.
const line = (seconds, id) => ({ ...voice.lines.streak, seconds, file: `generated/voice/${id}.wav`, loudness: Array(Math.round(seconds * 30)).fill(1) });
const said = (id) => ({ ...line(2.8, id), spoken: 'Ping, then night.', caption: 'Ping, then night.', words: voice.lines.streak.words });
const lines = Object.fromEntries(
  Object.entries(voice.lines).map(([id, l]) => [id, { ...l, loudness: Array(Math.round(l.seconds * 30)).fill(1) }]),
);
const loud = { ...voice, lines: { ...lines, notifications: said('notifications') } };
const beats = voiced.beats.flatMap((b) =>
  b.id === 'streak'
    ? [
        { id: 'notifications', spoken: 'Ping, then night.', caption: 'Ping, then night.', shot: 'banners', buddy: 'ringBell', maxSeconds: 9 },
        { ...b, shot: 'friends', segment: undefined },
      ]
    : [b]
);
const recorded = { ...shots, friends };
const build = (messages = notifications) =>
  buildTimeline({ script: { ...voiced, beats }, voice: loud, shots: recorded, notifications: messages });
const timeline = build();
const { buddy, fps } = timeline;
const beat = (id) => timeline.beats.find((b) => b.id === id);
// The first video frame of the first drawing on or after `frame`.
const drawnFrom = (frame) => Math.ceil((drawingFrom(frame, fps) * fps) / 12);
const boxOf = ({ x, y, width, bounce = 0, stretch = [1, 1], lean = 0 }) => {
  const w = width * stretch[0];
  const height = (width * stretch[1] * REST_BOX.height) / REST_BOX.width;
  const swung = height * Math.sin((lean * Math.PI) / 180);
  return { left: x - w / 2 + Math.min(swung, 0), right: x + w / 2 + Math.max(swung, 0), top: y - height - bounce, bottom: y };
};
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
// The frames from `from` to `to` on which the Buddy covers `box(frame)`.
const covering = (box, from, to) => {
  const hit = [];
  for (let f = from; f < to; f += 1) if (overlaps(boxOf(buddy[f]), box(f))) hit.push(f);
  return hit;
};

describe('the script', () => {
  it('rings in the notifications beat and waves in the friends beat', () => {
    const acts = Object.fromEntries(script.beats.map((b) => [b.shot, b.buddy]));
    expect([acts.banners, acts.friends]).toEqual(['ringBell', 'wave']);
  });
});

describe('ringBell', () => {
  const [morning, night] = timeline.banners;
  const ringing = [morning, night].map((b) => drawnFrom(b.startFrame));

  it('holds the bell up from the start of the beat until it sets off for the friends', () => {
    for (let f = drawnFrom(beat('notifications').showFrom); f <= ringing[1] + 12; f += 1) {
      expect(buddy[f], `frame ${f}`).toMatchObject({ action: 'ringBell', bell: expect.anything() });
    }
  });

  it('rings it as each banner drops, swinging it both ways and letting it settle', () => {
    for (const at of ringing) {
      expect(buddy[at - 1].bell?.tilt ?? 0).toBe(0);
      const tilts = buddy.slice(at, at + 15).map((p) => p.bell.tilt);
      expect(Math.min(...tilts)).toBeLessThan(-15);
      expect(Math.max(...tilts)).toBeGreaterThan(15);
      expect(buddy[at + 13].bell.tilt).toBe(0);
    }
  });

  it('walks in under the first banner and stands still for the second', () => {
    expect(buddy[ringing[0]].walking).toBe(true);
    expect(buddy[ringing[1]]).toMatchObject({ x: SPOTS.banners.x, walking: false });
  });

  it('sounds a bell on each ring, from the CC0 library, listed in the sound note', () => {
    const bells = timeline.cues.filter((c) => c.type === 'bell');
    expect(bells.map((c) => [c.frame, c.startFrame])).toEqual(ringing.map((f) => [f, f]));
    for (const { file } of bells) {
      expect(file).toMatch(/bell/);
      expect(existsSync(new URL(`../public/${file}`, import.meta.url))).toBe(true);
    }
    const licences = readFileSync(new URL('../public/sfx/LICENSES.md', import.meta.url), 'utf8');
    const note = soundNote({ licences, cues: bells, track: null, exports: [] });
    expect(note).toMatch(/notifications-bell-ding.*LegitCheese, CC0 1\.0, https:\/\/freesound\.org/);
  });

  it('never covers a banner, from the frame it starts to drop', () => {
    // A title of one line and a text of one in the morning, of two at night.
    const morningBox = { left: BANNER.left, right: BANNER.left + BANNER.width, top: BANNER.top, bottom: 545 };
    const nightBox = { ...morningBox, top: 569, bottom: 866 };
    expect(covering(() => morningBox, morning.startFrame, morning.endFrame)).toEqual([]);
    expect(covering(() => nightBox, night.startFrame, night.endFrame)).toEqual([]);
  });

  it('is refused when a banner is so tall the Buddy would cover it', () => {
    const tall = {
      title: "$1,234.50 past this month's budget, and more to say",
      body: 'Nothing was logged yesterday; add anything you spent and this will update.',
    };
    expect(() => build({ morning: tall, night: tall })).toThrow(/beat "notifications".*Buddy.*night banner/);
  });
});

describe('wave', () => {
  const [card] = timeline.cards;
  const { from, to } = { from: card.startFrame, to: card.endFrame };
  const k = card.at.width / card.source.width;
  const row = friends.boxes.leaderboardRow1;
  const topRow = {
    left: card.at.left + (row.x - card.source.x) * k,
    top: card.at.top + (row.y - card.source.y) * k,
    width: row.width * k,
    height: row.height * k,
  };
  const waving = buddy.slice(drawnFrom(from), to);

  it('walks to its spot under the banners, so it has arrived when the friends beat starts', () => {
    const start = beat('streak').showFrom;
    expect(buddy.slice(drawnFrom(start) - 20, drawnFrom(start)).some((p) => p.walking)).toBe(true);
    expect(buddy[drawnFrom(start)]).toMatchObject({ action: 'wave', x: SPOTS.friends.x, walking: false });
  });

  it('waves from the frame the leaderboard appears, up at the top row', () => {
    expect(buddy[drawnFrom(from) - 1].wave).toBeUndefined();
    for (const pose of waving) {
      const { side, angle } = pose.wave;
      // The row is left of it, so it waves its left arm, hand up.
      expect(side).toBe('left');
      expect(Math.abs(angle)).toBeGreaterThan(90);
    }
    // To and fro about the line from its shoulder to the middle of the row.
    const angles = waving.map((p) => p.wave.angle);
    const [x, y] = ARMS.left.from;
    const { x: at, y: feet, width } = waving[0];
    const unit = width / REST_BOX.width;
    const shoulder = { x: at + (x - REST_BOX.x - REST_BOX.width / 2) * unit, y: feet - (REST_BOX.y + REST_BOX.height - y) * unit };
    const aim = (Math.atan2(topRow.left + topRow.width / 2 - shoulder.x, topRow.top + topRow.height / 2 - shoulder.y) * 180) / Math.PI;
    expect((Math.min(...angles) + Math.max(...angles)) / 2).toBeCloseTo(aim, 0);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThanOrEqual(30);
  });

  it('stands under the card, never over a row of it', () => {
    const box = () => ({ left: card.at.left, right: card.at.left + card.at.width, top: card.at.top, bottom: card.at.top + card.at.height });
    expect(covering(box, from, to)).toEqual([]);
  });

  it('keeps clear of "5", the new badge and the "left to spend today" line while they are shown', () => {
    const badge = timeline.shots.find((s) => s.beatId === 'streak' && s.shot === 'home-d1');
    for (const name of ['streakCount', 'remainingLine']) {
      const { x, y, width, height } = recorded['home-d1'].boxes[name];
      const box = (f) => {
        const view = cameraAt(timeline.zooms, f);
        const a = through(view, onPhone(recorded['home-d1'], { x, y }));
        const b = through(view, onPhone(recorded['home-d1'], { x: x + width, y: y + height }));
        return { left: a.x, top: a.y, right: b.x, bottom: b.y };
      };
      expect(covering(box, badge.startFrame, badge.endFrame), name).toEqual([]);
    }
  });
});

describe('both', () => {
  it('stay inside the safe area and off the captions', () => {
    for (const id of ['notifications', 'streak']) {
      for (const pose of buddy.slice(beat(id).showFrom, beat(id).showTo)) {
        const box = boxOf(pose);
        expect(box.left).toBeGreaterThanOrEqual(SAFE.left);
        expect(box.right).toBeLessThanOrEqual(SAFE.right);
        expect(box.bottom).toBeLessThan(CAPTION_BAND.top);
      }
    }
  });
});
