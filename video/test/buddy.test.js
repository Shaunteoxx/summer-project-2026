import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { CAPTION_BAND, onPhone, SAFE, SCENE_BOX, through } from '../src/timeline/camera.js';
import { ACTIONS } from '../src/timeline/pieces/actions.js';
import { COUNT_UP_BOX } from '../src/timeline/pieces/countUp.js';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import script from './fixtures/script.json';
import { voiced } from './fixtures/voiced.js';

// The voiced fixture's beats: hook 0-99, number 99-189, kopi 189-318,
// tomorrow 318-507, streak 507-576, end 576-690. Each line starts 3 frames in.

// A loudness that differs from frame to frame, so a wrong offset shows.
const ramp = (seconds) => Array.from({ length: Math.round(seconds * 30) }, (_, i) => ((i % 9) + 1) / 10);
const loud = {
  ...voice,
  lines: Object.fromEntries(Object.entries(voice.lines).map(([id, line]) => [id, { ...line, loudness: ramp(line.seconds) }])),
};
const timeline = buildTimeline({ script: voiced, voice: loud, shots });
const { buddy } = timeline;
const frames = buddy.map((pose, frame) => ({ ...pose, frame }));
// The frames on which a new drawing starts.
const changes = frames.filter((p) => p.frame === 0 || p.drawing !== buddy[p.frame - 1].drawing).map((p) => p.frame);
// The frames of the beats that only stand, from the first drawing after the four that act.
// The end beat hops into the icon instead (test/ending.test.js).
const standing = buddy.slice(timeline.beats.find((b) => b.id === 'streak').showFrom + 3, timeline.beats.find((b) => b.id === 'end').showFrom);
const line = (frame) => timeline.beats.find((b) => frame >= b.voice.startFrame && frame < b.voice.endFrame);

describe('the Buddy track', () => {
  it('has the Buddy standing on every frame of a beat with no action of its own yet', () => {
    expect(buddy).toHaveLength(timeline.durationInFrames);
    for (const pose of standing) {
      expect(pose).toMatchObject({ action: 'stand', width: 240 });
    }
  });

  it('stands in the safe area, feet just above the captions', () => {
    for (const { x, y, width } of standing) {
      expect(x - width / 2).toBeGreaterThanOrEqual(SAFE.left);
      expect(x + width / 2).toBeLessThanOrEqual(SAFE.right);
      expect(y).toBeLessThan(CAPTION_BAND.top);
      expect(y).toBeGreaterThan(CAPTION_BAND.top - 20);
    }
  });

  it('changes drawing 12 times a second, held 3 and 2 frames in turn', () => {
    expect(changes.slice(0, 7)).toEqual([0, 3, 5, 8, 10, 13, 15]);
    for (let i = 1; i < changes.length; i += 1) expect([2, 3]).toContain(changes[i] - changes[i - 1]);
    expect(changes.filter((f) => f < 300)).toHaveLength(120);
  });

  it('counts each beat’s drawings from nought', () => {
    // The first drawing to start inside the number beat.
    expect(buddy[100].drawing).toBe(0);
    expect(buddy[103].drawing).toBe(1);
    expect(buddy[99].drawing).toBeGreaterThan(1);
  });

  it('shuts its mouth outside the voice lines', () => {
    const silent = frames.filter((p) => !line(p.frame));
    expect(silent.length).toBeGreaterThan(0);
    expect(silent.filter((p) => p.mouth !== 0)).toEqual([]);
  });

  it('opens its mouth by the line’s loudness on each drawing', () => {
    const inside = changes.filter((f) => line(f));
    expect(inside.length).toBeGreaterThan(100);
    for (const frame of inside) {
      const beat = line(frame);
      expect(buddy[frame].mouth).toBe(loud.lines[beat.id].loudness[frame - beat.voice.startFrame]);
    }
  });

  it('holds the mouth through a drawing', () => {
    for (const p of frames.filter((f) => line(f.frame) && !changes.includes(f.frame) && line(f.frame - 1))) {
      expect(p.mouth).toBe(buddy[p.frame - 1].mouth);
    }
  });

  it('bounces with the mouth', () => {
    expect(Math.max(...buddy.map((p) => p.bounce))).toBeGreaterThan(5);
    for (const { mouth, bounce } of buddy) expect(bounce).toBeCloseTo(mouth * 14, 6);
  });

  it('keeps its mouth shut with no voice', () => {
    const quiet = buildTimeline({ script, shots }).buddy;
    expect(quiet.filter((p) => p.mouth !== 0 || p.bounce !== 0)).toEqual([]);
  });

  it('is refused when a voice line has no loudness', () => {
    const { loudness, ...bare } = loud.lines.kopi;
    const stale = { ...loud, lines: { ...loud.lines, kopi: bare } };
    expect(() => buildTimeline({ script: voiced, voice: stale, shots })).toThrow(/beat "kopi".*loudness.*npm run voice/);
  });
});

describe('blinks', () => {
  const starts = frames.filter((p) => p.blink && !buddy[p.frame - 1]?.blink).map((p) => p.frame);

  it('come now and then, two drawings long', () => {
    expect(starts.length).toBeGreaterThanOrEqual(5);
    expect(starts.length).toBeLessThanOrEqual(12);
    for (const start of starts) {
      const length = frames.slice(start).findIndex((p) => !p.blink);
      expect([4, 5, 6]).toContain(length);
    }
  });

  it('never fall in a line’s first word', () => {
    for (const beat of timeline.beats) {
      const first = loud.lines[beat.id].words[0];
      const from = beat.voice.startFrame + Math.round(first.start * 30);
      const to = beat.voice.startFrame + Math.round(first.end * 30);
      expect(buddy.slice(from, to).filter((p) => p.blink)).toEqual([]);
    }
  });
});

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
// The Buddy's art is 816 units wide and 791 tall (src/buddy/art.js).
const restBox = ({ x, y, width }) => ({ left: x - width / 2, right: x + width / 2, top: y - (width * 791) / 816, bottom: y });

describe('the Buddy and what a beat is about', () => {
  it('never covers a zoom target', () => {
    const targets = timeline.zooms.filter((z) => z.target);
    expect(targets.length).toBeGreaterThanOrEqual(3);
    for (const zoom of targets) {
      const manifest = shots[timeline.shots.find((s) => s.beatId === zoom.beatId).shot];
      const box = manifest.boxes[zoom.target];
      const a = through(zoom.view, onPhone(manifest, box));
      const b = through(zoom.view, onPhone(manifest, { x: box.x + box.width, y: box.y + box.height }));
      const focus = { left: a.x, top: a.y, right: b.x, bottom: b.y };
      expect(overlaps(restBox(buddy[zoom.endFrame]), focus)).toBe(false);
    }
  });

  it('stays under the figures at the top of its loudest bounce', () => {
    const highest = restBox(standing[0]).top - 14;
    expect(highest).toBeGreaterThanOrEqual(SCENE_BOX.bottom);
    expect(highest).toBeGreaterThanOrEqual(COUNT_UP_BOX.bottom);
  });

  it('refuses a squash that takes it past the safe area, naming the beat', () => {
    const { hopOnto } = ACTIONS;
    // Inside at rest, 4 px short of the edge, and past it once squashed.
    const spot = { x: SAFE.right - 124, y: 1060, width: 240 };
    ACTIONS.hopOnto = (context) => {
      const own = hopOnto(context);
      return { ...own, spot, at: () => ({ ...spot, walking: false, stage: 'crouch', stretch: [1.12, 0.86] }) };
    };
    try {
      expect(() => buildTimeline({ script: voiced, voice: loud, shots })).toThrow(/beat "number".*Buddy.*safe area/);
    } finally {
      ACTIONS.hopOnto = hopOnto;
    }
  });

  it('refuses a zoom target it would cover in the air, as the camera leaves before the beat ends', () => {
    const { catchAndToss } = ACTIONS;
    const leaving = timeline.zooms.find((z) => z.beatId === 'kopi').startFrame;
    const beatEnds = timeline.beats.find((b) => b.id === 'number').endFrame;
    expect(leaving).toBeLessThan(beatEnds - 2);
    const first = Math.ceil((leaving * 12) / 30);
    ACTIONS.catchAndToss = (context) => {
      const own = catchAndToss(context);
      const over = { x: 660, y: 1000, width: 240, walking: false, stage: 'top', air: 60 };
      return { ...own, from: first, at: (n) => (n === 0 ? over : n < 8 ? { x: 820, y: 1040, width: 240, walking: false } : own.at(n + first - own.from)) };
    };
    try {
      expect(() => buildTimeline({ script: voiced, voice: loud, shots })).toThrow(/beat "number".*Buddy.*remainingLine/);
    } finally {
      ACTIONS.catchAndToss = catchAndToss;
    }
  });

  it('refuses a zoom target it would cover, naming the beat', () => {
    const tall = {
      ...shots,
      'log-kopi': { ...shots['log-kopi'], boxes: { ...shots['log-kopi'].boxes, homeHero: { x: 331, y: 500, width: 508, height: 420 } } },
    };
    expect(() => buildTimeline({ script: voiced, voice: loud, shots: tall })).toThrow(/beat "kopi".*Buddy.*homeHero/);
  });
});
