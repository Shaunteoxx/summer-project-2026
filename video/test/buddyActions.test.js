// What the Buddy does in the first four beats (ticket 07), frame by frame.
import { existsSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import script from '../script.json';
import { KopiCup } from '../src/buddy/KopiCup.jsx';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { cameraAt, CAPTION_BAND, HOOK_BOX, onPhone, SAFE, through } from '../src/timeline/camera.js';
import { CLOSE_WIDTH, HOP_REACH, moveTo, REST_WIDTH, SPOTS } from '../src/timeline/pieces/actions.js';
import { COUNT_UP_BOX } from '../src/timeline/pieces/countUp.js';
import { RIPPLE_FRAMES, RIPPLE_RADIUS } from '../src/timeline/pieces/taps.js';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

const loud = {
  ...voice,
  lines: Object.fromEntries(Object.entries(voice.lines).map(([id, line]) => [id, { ...line, loudness: Array(Math.round(line.seconds * 30)).fill(1) }])),
};
const timeline = buildTimeline({ script: voiced, voice: loud, shots });
const { buddy } = timeline;
const beat = (id) => timeline.beats.find((b) => b.id === id);
const frames = buddy.map((pose, frame) => ({ ...pose, frame }));
const during = (action) => frames.filter((p) => p.action === action);
// The first frame of each drawing on the 12 a second clock.
const isDrawn = (frame) => Math.floor((frame * 12) / 30) !== Math.floor(((frame - 1) * 12) / 30);
// The stages of a run of poses, each once.
const stages = (poses) => poses.map((p) => p.stage).filter((s, i, all) => s && s !== all[i - 1]);
const HOP = ['crouch', 'launch', 'top', 'fall', 'land', 'settle'];
const landings = frames.filter((p) => p.stage === 'land' && buddy[p.frame - 1]?.stage !== 'land').map((p) => p.frame);

// The Buddy's art is 816 units wide and 791 tall, feet at the bottom (src/buddy/art.js).
const boxOf = ({ x, y, width, clipBelow = Infinity, bounce = 0, stretch = [1, 1] }) => {
  const w = width * stretch[0];
  return { left: x - w / 2, right: x + w / 2, top: y - (width * stretch[1] * 791) / 816 - bounce, bottom: Math.min(y, clipBelow) };
};
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const zoomedBox = (zoom) => {
  const manifest = shots[zoom.shot];
  const box = manifest.boxes[zoom.target];
  const a = through(zoom.view, onPhone(manifest, box));
  const b = through(zoom.view, onPhone(manifest, { x: box.x + box.width, y: box.y + box.height }));
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
};
const covering = (area, from, to) => frames.slice(from, to).filter((p) => overlaps(boxOf(p), area)).map((p) => p.frame);

describe('the script', () => {
  it('names the four actions on the first four beats', () => {
    expect(script.beats.slice(0, 4).map((b) => [b.id, b.buddy])).toEqual([
      ['hook', 'peek'],
      ['number', 'hopOnto'],
      ['kopi', 'catchAndToss'],
      ['tomorrow', 'jump'],
    ]);
  });
});

describe('peek', () => {
  const peeking = during('peek').filter((p) => p.brows === 'worried');

  it('peeks up in the hook, big and worried, from behind the captions’ top edge', () => {
    expect(buddy[0]).toMatchObject({ action: 'peek', width: 400, brows: 'worried', clipBelow: CAPTION_BAND.top });
    expect(peeking.length).toBeGreaterThan(30);
  });

  it('rises over the first drawings until its eyes and mouth are over the edge', () => {
    expect(buddy[5].y).toBeLessThan(buddy[0].y);
    const up = buddy[20];
    const k = up.width / 816;
    // The mouth, open wide, reaches grid y 770; the art's feet are at 968.
    expect(up.y - (968 - 770) * k).toBeLessThanOrEqual(CAPTION_BAND.top + 1);
    expect(up.y).toBeGreaterThan(CAPTION_BAND.top);
  });

  it('then climbs out and walks right, to where it will hop from', () => {
    const walking = during('peek').filter((p) => p.walking);
    expect(walking.length).toBeGreaterThan(8);
    expect(walking.at(-1).x).toBeGreaterThan(walking[0].x + 100);
    const end = buddy[beat('number').showFrom - 1];
    expect(end.width).toBe(240);
    expect(end.y).toBeLessThan(CAPTION_BAND.top);
  });

  it('leaves the calendar and "$???" clear', () => {
    expect(covering(HOOK_BOX, 0, beat('hook').showTo)).toEqual([]);
  });
});

describe('hopOnto', () => {
  const zoom = timeline.zooms.find((z) => z.target === 'remainingLine');
  const hopping = during('hopOnto');

  it('hops after the phone settles, through the hop drawings in turn', () => {
    expect(stages(hopping).slice(0, 6)).toEqual(HOP);
    const takeoff = hopping.find((p) => p.stage === 'launch').frame;
    // The phone takes 14 frames to rise.
    expect(takeoff).toBeGreaterThanOrEqual(beat('number').showFrom + 12);
    expect(takeoff).toBeLessThan(beat('number').showFrom + 20);
  });

  it('lands higher up, on the card, before the line is in focus', () => {
    const landed = hopping.find((p) => p.stage === 'land');
    expect(landed.frame).toBeLessThanOrEqual(zoom.endFrame);
    expect(landed.y).toBeLessThan(buddy[beat('number').showFrom].y - 40);
  });

  it('never covers the "left to spend today" line while it is in focus', () => {
    const next = timeline.zooms[timeline.zooms.indexOf(zoom) + 1];
    expect(covering(zoomedBox(zoom), zoom.endFrame, next.startFrame)).toEqual([]);
  });
});

describe('catchAndToss', () => {
  const tap = timeline.taps[0];
  const withCup = frames.filter((p) => p.cup);

  it('catches a cup as the entry starts and has tossed it into the phone on the first tap', () => {
    expect(withCup.every((p) => p.action === 'catchAndToss')).toBe(true);
    const held = withCup.filter((p) => p.cup.held);
    expect(held.length).toBeGreaterThan(0);
    expect(held.at(-1).frame).toBeLessThan(tap.frame);
    const last = withCup.at(-1);
    const at = through(cameraAt(timeline.zooms, tap.frame), tap);
    expect(Math.hypot(last.cup.x - at.x, last.cup.y - at.y)).toBeLessThan(RIPPLE_RADIUS);
    expect(last.frame).toBeGreaterThanOrEqual(tap.frame - 1);
    expect(last.frame).toBeLessThan(tap.frame + 3);
  });

  it('flies the cup in before it catches it', () => {
    const first = withCup[0];
    expect(first.cup.held).toBeFalsy();
    expect(first.frame).toBeLessThan(tap.frame - 12);
  });

  it('keeps every tap point clear while its tap plays', () => {
    expect(timeline.taps.length).toBeGreaterThan(5);
    for (const { frame, x, y, target } of timeline.taps) {
      for (let f = frame; f < frame + RIPPLE_FRAMES; f += 1) {
        const at = through(cameraAt(timeline.zooms, f), { x, y });
        const ripple = { left: at.x - RIPPLE_RADIUS, right: at.x + RIPPLE_RADIUS, top: at.y - RIPPLE_RADIUS, bottom: at.y + RIPPLE_RADIUS };
        expect(overlaps(boxOf(buddy[f]), ripple), `${target} on frame ${f}`).toBe(false);
      }
    }
  });

  it('keeps the cup over the line’s right and above the captions', () => {
    const zoom = timeline.zooms.find((z) => z.target === 'remainingLine');
    for (const { cup, frame } of withCup) {
      expect(cup.y + cup.size / 2).toBeLessThan(CAPTION_BAND.top);
      expect(cup.x + cup.size / 2).toBeLessThanOrEqual(SAFE.right);
      if (frame < timeline.zooms[timeline.zooms.indexOf(zoom) + 1].startFrame) {
        expect(cup.x - cup.size / 2).toBeGreaterThanOrEqual(zoomedBox(zoom).right);
      }
    }
  });

  it('draws the cup with no words and no figures', () => {
    const svg = renderToStaticMarkup(createElement(KopiCup));
    expect(svg).not.toMatch(/<text|>[^<]*\d[^<]*</);
  });
});

describe('jump', () => {
  const { gainFrame, startFrame, endFrame } = timeline.countUp;

  it('leaves the ground on the frame the "+$" lands', () => {
    expect(buddy[gainFrame].stage).toBe('launch');
    expect(buddy[gainFrame - 4].stage).toBe('crouch');
    expect(stages(during('jump'))).toEqual(HOP);
    expect(Math.min(...during('jump').map((p) => p.y))).toBeLessThan(buddy[startFrame].y - 60);
  });

  it('never covers the count-up', () => {
    expect(covering(COUNT_UP_BOX, startFrame, endFrame)).toEqual([]);
  });
});

describe('every action', () => {
  it('changes its drawing only 12 times a second', () => {
    const drawn = ({ mouth, bounce, blink, ...rest }) => rest;
    for (let f = 1; f < buddy.length; f += 1) {
      if (!isDrawn(f)) expect(drawn(buddy[f]), `frame ${f}`).toEqual(drawn(buddy[f - 1]));
    }
  });

  it('keeps the mouth on the voice', () => {
    for (const id of ['hook', 'number', 'kopi', 'tomorrow']) {
      expect(buddy[beat(id).voice.startFrame + 6].mouth).toBe(1);
    }
  });

  it('keeps the Buddy off the captions', () => {
    expect(covering(CAPTION_BAND, 0, buddy.length)).toEqual([]);
  });

  it('only stands when nothing has been recorded', () => {
    expect(new Set(buildTimeline({ script: voiced, voice: loud }).buddy.map((p) => p.action))).toEqual(new Set(['stand']));
  });
});

describe('moving about (v2-23)', () => {
  const standingIn = (id) => frames.slice(beat(id).showFrom, beat(id).showTo).filter((p) => !p.walking && !p.stage && !p.brows && !p.cup);

  it('is about 240 px wide on the ground, and 400 for the peek', () => {
    expect(new Set(frames.filter((p) => p.brows).map((p) => p.width))).toEqual(new Set([400]));
    expect(new Set(standingIn('number').concat(standingIn('tomorrow')).map((p) => p.width))).toEqual(new Set([240]));
  });

  it('has its own spot in each beat', () => {
    const spots = ['hook', 'number', 'kopi', 'tomorrow', 'streak', 'end'].map((id) => {
      const { x, y } = buddy[beat(id).showTo - 1];
      return `${x},${y}`;
    });
    for (let i = 1; i < spots.length; i += 1) expect(spots[i], `beat ${i}`).not.toBe(spots[i - 1]);
  });

  it('walks to a beat’s spot when the beat has no action of its own', () => {
    for (const id of ['streak']) {
      const moving = frames.slice(beat(id).showFrom, beat(id).showFrom + 15).filter((p) => p.walking);
      expect(moving.length, id).toBeGreaterThan(5);
    }
  });

  it('keeps reacting once it is there', () => {
    for (const id of ['number', 'kopi', 'streak']) {
      expect(standingIn(id).some((p) => p.gesture?.startsWith('point')), id).toBe(true);
    }
  });
});

describe('travelling to a beat’s spot', () => {
  const beatAt = { shot: 'friends', showFrom: 0, showTo: 90 };
  const spot = SPOTS.friends;
  const trip = (away) => {
    const { at } = moveTo({ beat: beatAt, fps: 30, prior: { ...spot, x: spot.x - away } });
    return Array.from({ length: 20 }, (_, n) => at(n));
  };

  it('has one size at rest and one for the close-ups', () => {
    expect([REST_WIDTH, CLOSE_WIDTH]).toEqual([240, 400]);
    expect(buddy[0].width).toBe(CLOSE_WIDTH);
  });

  it('hops when the spot is close', () => {
    const poses = trip(HOP_REACH);
    expect(stages(poses)).toEqual(HOP);
    expect(poses.some((p) => p.walking)).toBe(false);
    expect(poses.at(-1).x).toBe(spot.x);
  });

  it('walks when it is further than a hop', () => {
    const poses = trip(HOP_REACH + 1);
    expect(poses[0].walking).toBe(true);
    expect(poses.some((p) => p.stage)).toBe(false);
    expect(poses.at(-1).x).toBe(spot.x);
  });

  it('gives every beat’s shot a spot unlike the one before', () => {
    const shots = ['period-sheet', 'phone-plan', 'banners', 'friends', 'end-card'];
    for (let i = 1; i < shots.length; i += 1) expect(SPOTS[shots[i]].x).not.toBe(SPOTS[shots[i - 1]].x);
  });
});

describe('leaning on a key word', () => {
  // Each line's last word, from the voice manifest.
  const lastWord = (id) => {
    const { start, end } = loud.lines[id].words.at(-1);
    return frames.slice(beat(id).voice.startFrame + Math.round(start * 30), beat(id).voice.startFrame + Math.round(end * 30));
  };

  it('leans toward the middle of the screen while it stands', () => {
    const leaning = frames.filter((p) => p.lean);
    expect(leaning.length).toBeGreaterThan(0);
    for (const { x, lean, walking, stage } of leaning) {
      expect(Math.sign(lean)).toBe(x >= 540 ? -1 : 1);
      expect(walking || stage).toBeFalsy();
    }
    expect(lastWord('number').some((p) => p.lean)).toBe(true);
  });

  it('leans only on that word', () => {
    const said = timeline.beats.flatMap((b) => lastWord(b.id).map((p) => p.frame));
    // A drawing holds up to two frames past the word's end.
    for (const { frame } of frames.filter((p) => p.lean)) {
      expect(said.some((f) => frame - f >= 0 && frame - f <= 2), `frame ${frame}`).toBe(true);
    }
  });
});

describe('landing sounds', () => {
  const cues = timeline.cues.filter((c) => c.type === 'land');

  it('one on each landing: out of the peek, onto the card, after the toss, after the jump and into the icon', () => {
    expect(landings).toHaveLength(5);
    expect(cues.map((c) => [c.frame, c.startFrame])).toEqual(landings.map((f) => [f, f]));
  });

  it('are soft files in the package', () => {
    for (const cue of cues) {
      expect(cue.file).toMatch(/impactsoft/);
      expect(cue.gainDb).toBeLessThanOrEqual(-20);
      expect(existsSync(new URL(`../public/${cue.file}`, import.meta.url))).toBe(true);
    }
  });
});
