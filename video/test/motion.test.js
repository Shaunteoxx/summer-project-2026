// The motion layer (ticket 10): the camera's 3D tilt, the flying money card,
// kinetic type, and a moving element in every beat. (No HUD frame since v2-28.)
import { describe, expect, it } from 'vitest';
import realScript from '../script.json';
import { beatsWithoutMotion } from '../src/timeline/movement.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { CAPTION_BAND, cameraAt, onPhone, SAFE, through, tiltAt } from '../src/timeline/camera.js';
import { flyingAt, flyingCards } from '../src/timeline/pieces/flyingCards.js';
import friends from './fixtures/friends.json';
import notifications from './fixtures/notifications.json';
import shots from './fixtures/shots.json';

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
const manifests = { ...shots, friends, 'phone-plan': phonePlan };

// The real script, voiced at 0.3 s a word, the long hook at 0.25 so the video fits 23–27 s.
const lines = Object.fromEntries(
  realScript.beats.map((b) => {
    const texts = b.caption.split(/\s+/);
    const step = b.id === 'hook' ? 0.25 : 0.3;
    const seconds = Math.round(texts.length * step * 100) / 100;
    return [
      b.id,
      {
        spoken: b.spoken,
        caption: b.caption,
        file: `generated/voice/${b.id}.wav`,
        seconds,
        words: texts.map((text, i) => ({ text, start: +(i * step).toFixed(2), end: +((i + 1) * step).toFixed(2) })),
        loudness: Array(Math.round(seconds * 30)).fill(1),
        levelDb: -20,
      },
    ];
  }),
);
const voice = { voice: realScript.voice, lines };
const timeline = buildTimeline({ script: realScript, voice, shots: manifests, notifications });
const beat = (id) => timeline.beats.find((b) => b.id === id);

const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (box, area) => box.left >= area.left - 1e-6 && box.right <= area.right + 1e-6 && box.top >= area.top - 1e-6 && box.bottom <= area.bottom + 1e-6;
const shownBox = (shot, name, view) => {
  const manifest = manifests[shot];
  const box = manifest.boxes[name];
  const a = through(view, onPhone(manifest, box));
  const b = through(view, onPhone(manifest, { x: box.x + box.width, y: box.y + box.height }));
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
};

describe('the camera tilt', () => {
  it('flies the phone in tilted at the number beat and settles it flat', () => {
    const [tilt, ...others] = timeline.tilts;
    expect(others).toEqual([]);
    expect(tilt.beatId).toBe('number');
    expect(tilt.startFrame).toBe(beat('number').startFrame);
    expect(Math.abs(tiltAt(timeline.tilts, tilt.startFrame).x)).toBeGreaterThan(10);
    expect(tiltAt(timeline.tilts, tilt.endFrame)).toEqual({ x: 0, y: 0 });
  });

  it('has no tilt on any frame from a zoom target coming into focus to the end of its beat', () => {
    const targets = timeline.zooms.filter((z) => z.target);
    expect(targets.length).toBeGreaterThan(3);
    for (const zoom of targets) {
      const { endFrame } = timeline.beats.find((b) => b.id === zoom.beatId);
      for (let frame = zoom.startFrame; frame < endFrame; frame += 1) {
        expect(tiltAt(timeline.tilts, frame), `frame ${frame}, beat ${zoom.beatId}`).toEqual({ x: 0, y: 0 });
      }
    }
  });
});

describe('the flying money card', () => {
  const [card, ...others] = timeline.flyingCards;
  const zoom = timeline.zooms.find((z) => z.target === 'remainingLine');
  const frames = Array.from({ length: card.endFrame - card.startFrame + 1 }, (_, i) => card.startFrame + i);

  it('is one crop of the recorded "left to spend today" box, in the number beat', () => {
    expect(others).toEqual([]);
    expect(card).toMatchObject({ beatId: 'number', shot: 'home-d' });
    const line = shots['home-d'].boxes.remainingLine;
    expect(card.source.x).toBeLessThanOrEqual(line.x);
    expect(card.source.x + card.source.width).toBeGreaterThanOrEqual(line.x + line.width);
    expect(card.source.y).toBeLessThanOrEqual(line.y);
    expect(card.source.y + card.source.height).toBeGreaterThanOrEqual(line.y + line.height);
    expect(card.source.width).toBeLessThan(shots['home-d'].width / 2);
  });

  it('lifts off the line where it sits, and settles back on it as the camera lands', () => {
    const start = flyingAt(card, card.startFrame);
    const line = shownBox('home-d', 'remainingLine', cameraAt(timeline.zooms, card.startFrame));
    expect(start.left + start.width / 2).toBeCloseTo((line.left + line.right) / 2, 0);
    expect(start.top + start.height / 2).toBeCloseTo((line.top + line.bottom) / 2, 0);
    expect(card.endFrame).toBe(zoom.endFrame);
  });

  it('stays inside the safe area, clear of the caption band', () => {
    for (const frame of frames) {
      const at = flyingAt(card, frame);
      const box = { left: at.left, top: at.top, right: at.left + at.width, bottom: at.top + at.height };
      expect(inside(box, SAFE), `frame ${frame}`).toBe(true);
      expect(meets(box, CAPTION_BAND), `frame ${frame}`).toBe(false);
    }
  });

  it('refuses a flight that would cover the caption band or leave the safe area, naming the beat and the frame', () => {
    const low = { ...shots['home-d'], boxes: { ...shots['home-d'].boxes, remainingLine: { x: 105, y: 2250, width: 447, height: 48 } } };
    expect(() => buildTimeline({ script: realScript, voice, shots: { ...manifests, 'home-d': low }, notifications })).toThrow(
      /beat "number": the flying card would (cover the caption band|leave the safe area) on frame \d+/,
    );
  });

  it('refuses a flight over another zoom target while that target is in focus', () => {
    const i = timeline.zooms.indexOf(zoom);
    const hero = { ...zoom, target: 'homeHero', startFrame: card.startFrame - 10, endFrame: card.startFrame, view: cameraAt(timeline.zooms, card.startFrame) };
    const zooms = [...timeline.zooms.slice(0, i), hero, ...timeline.zooms.slice(i)];
    expect(() => flyingCards({ shots: manifests }, { shots: timeline.shots, zooms })).toThrow(
      /beat "number": the flying card would cover the zoom target "homeHero" on frame \d+/,
    );
  });

  it('is gone before the zoom target is in focus, so it never covers it', () => {
    expect(card.endFrame).toBeLessThanOrEqual(zoom.endFrame);
    const focus = shownBox('home-d', 'remainingLine', zoom.view);
    // Mid-flight, while it is away from the line, it is clear of where the line will sit.
    const mid = flyingAt(card, Math.round((card.startFrame + card.endFrame) / 2));
    expect(meets({ left: mid.left, top: mid.top, right: mid.left + mid.width, bottom: mid.top + mid.height }, focus)).toBe(false);
  });
});

describe('kinetic type', () => {
  const expected = {
    number: 'one number',
    kopi: 'kopi',
    allowance: 'Allowance',
    bills: 'repeat',
    notifications: 'ping',
    friends: 'streak',
  };

  it('puts one or two of a line\'s own words on the beats that have room, none on the end or the count-up', () => {
    expect(Object.fromEntries(timeline.kinetic.map((k) => [k.beatId, k.text]))).toEqual(expected);
    expect(timeline.kinetic.some((k) => k.beatId === 'end')).toBe(false);
  });

  it('is never a figure', () => {
    for (const k of timeline.kinetic) expect(k.text).not.toMatch(/[\d$%]/);
  });

  it('lands on its first word in the voice, and stays inside its beat', () => {
    for (const k of timeline.kinetic) {
      const b = beat(k.beatId);
      const words = realScript.beats.find((x) => x.id === k.beatId).caption.replace(/[?.,:…!]/g, '').toLowerCase().split(/\s+/);
      const first = words.indexOf(k.text.toLowerCase().split(' ')[0]);
      expect(first).toBeGreaterThanOrEqual(0);
      const spoken = b.voice.startFrame + Math.round(lines[k.beatId].words[first].start * 30);
      expect(Math.abs(k.startFrame - spoken)).toBeLessThanOrEqual(3);
      expect(k.startFrame).toBeGreaterThanOrEqual(b.startFrame);
      expect(k.endFrame).toBeLessThanOrEqual(b.endFrame);
    }
  });

  it('stays inside the safe area, clear of the caption band, the zoomed figure and the flying card', () => {
    for (const k of timeline.kinetic) {
      expect(inside(k.box, SAFE), k.beatId).toBe(true);
      expect(meets(k.box, CAPTION_BAND), k.beatId).toBe(false);
      // While a zoom target is in focus: from its zoom landing to the end of the beat.
      const focused = timeline.zooms.filter((z) => z.beatId === k.beatId && z.target && z.endFrame < k.endFrame);
      for (const zoom of focused) {
        const focus = shownBox(zoom.shot, zoom.target, zoom.view);
        expect(meets(k.box, focus), `${k.beatId} over ${zoom.target}`).toBe(false);
      }
      for (const c of timeline.flyingCards.filter((c) => c.beatId === k.beatId)) {
        for (let f = Math.max(k.startFrame, c.startFrame); f <= Math.min(k.endFrame, c.endFrame); f += 1) {
          const at = flyingAt(c, f);
          expect(meets(k.box, { left: at.left, top: at.top, right: at.left + at.width, bottom: at.top + at.height }), `${k.beatId} frame ${f}`).toBe(false);
        }
      }
    }
  });

  it('is refused if it is a figure, or not a run of the beat\'s own caption words', () => {
    const withKinetic = (kinetic) => ({
      ...realScript,
      beats: realScript.beats.map((b) => (b.id === 'kopi' ? { ...b, kinetic } : b)),
    });
    const build = (kinetic) => () => buildTimeline({ script: withKinetic(kinetic), voice, shots: manifests, notifications });
    expect(build('banana')).toThrow(/beat "kopi".*kinetic/);
    expect(build('Grab log')).toThrow(/beat "kopi".*kinetic/);
  });
});

describe('a moving element in every beat', () => {
  it('has one besides the Buddy and the captions in every beat but the bare end card', () => {
    expect(beatsWithoutMotion(timeline)).toEqual([]);
  });

  it('notices the beats whose only motion is taken away', () => {
    const bare = { ...timeline, kinetic: [], drops: [] };
    expect(beatsWithoutMotion(bare)).toEqual(['kopi', 'allowance', 'bills']);
  });
});
