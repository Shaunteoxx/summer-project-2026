// Black-box tests for the promo video's timeline builder (Seam 2), written from
// .scratch/blackbox/promo-video-v2/contract.md and the spec alone.
import { describe, expect, it } from 'vitest';
import realScript from '../script.json';
import { toSrt } from '../src/captions/srt.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { bannerBoxes } from '../src/timeline/banner.js';
import { CAPTION_BAND, REST, SAFE, cameraAt, onPhone, through, tiltAt } from '../src/timeline/camera.js';
import { checkScript } from '../src/timeline/checkScript.js';
import { END_TITLE_BOX, titleWords } from '../src/timeline/endCard.js';
import { DRAWINGS, FPS, drawingFrom, frameOfDrawing } from '../src/timeline/fps.js';
import { hudFrame } from '../src/timeline/hud.js';
import { beatsWithoutMotion, motionOf } from '../src/timeline/movement.js';
import { CLOSE_WIDTH, REST_WIDTH, boxOf } from '../src/timeline/pieces/actions.js';
import { COUNT_UP_BOX, countAt } from '../src/timeline/pieces/countUp.js';
import { flyingAt } from '../src/timeline/pieces/flyingCards.js';
import { MUSIC_LEVELS, musicGainDb, musicVolume, quietCopy } from '../src/timeline/pieces/music.js';
import { reviewFrames } from '../src/review/reviewFrames.js';
import friends from './fixtures/friends.json';
import notifications from './fixtures/notifications.json';
import fixtureScript from './fixtures/script.json';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

// ---------------------------------------------------------------- helpers

const rect = (b) =>
  b.left !== undefined
    ? { left: b.left, top: b.top, right: b.right ?? b.left + b.width, bottom: b.bottom ?? b.top + b.height }
    : { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height };
const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (box, area) =>
  box.left >= area.left - 1e-6 && box.right <= area.right + 1e-6 && box.top >= area.top - 1e-6 && box.bottom <= area.bottom + 1e-6;
const named = (id) => new RegExp(`["'\\s(]${id}["'\\s):,]`);
const size = (m) => (Array.isArray(m) ? m.length : m && typeof m === 'object' ? Object.keys(m).length : m ? 1 : 0);

// A line of `seconds` whose words share the time evenly; loudness is `level` on every frame.
const lineOf = (text, seconds, level = 1, levelDb = -20) => {
  const texts = text.split(/\s+/);
  const each = seconds / texts.length;
  return {
    spoken: text,
    caption: text,
    file: 'a.wav',
    seconds,
    words: texts.map((t, i) => ({ text: t, start: +(i * each).toFixed(4), end: +((i + 1) * each).toFixed(4) })),
    loudness: Array(Math.round(seconds * 30)).fill(level),
    levelDb,
  };
};
const ramp = (n) => Array.from({ length: n }, (_, i) => ((i % 9) + 1) / 10);

// Scenario F: the fixture script and its voice, with a loudness that differs frame to frame.
const rampVoice = {
  ...voice,
  lines: Object.fromEntries(Object.entries(voice.lines).map(([id, l]) => [id, { ...l, loudness: ramp(Math.round(l.seconds * 30)) }])),
};
const F = buildTimeline({ script: voiced, voice: rampVoice, shots });
const withBeat = (id, changes, script = voiced) => ({ ...script, beats: script.beats.map((b) => (b.id === id ? { ...b, ...changes } : b)) });
const buildF = (over = {}) => () => buildTimeline({ script: voiced, voice: rampVoice, shots, ...over });
const withShot = (name, changes) => ({ ...shots, [name]: { ...shots[name], ...changes } });

// Scenario R: the real script, every shot, voiced at 0.3 s a word (the hook at 0.25).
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
const rLines = (levelDb = -20) =>
  Object.fromEntries(
    realScript.beats.map((b) => {
      const count = b.caption.split(/\s+/).length;
      const step = b.id === 'hook' ? 0.25 : 0.3;
      return [b.id, lineOf(b.caption, Math.round(count * step * 100) / 100, 1, levelDb)];
    }),
  );
const rVoice = { voice: realScript.voice, lines: rLines() };
const buildR = (over = {}) => buildTimeline({ script: realScript, voice: rVoice, shots: manifests, notifications, ...over });
const R = buildR();
const beatOf = (t, id) => t.beats.find((b) => b.id === id);
const shotOf = (t, id) => t.shots.find((s) => s.beatId === id);

const shownBox = (zoom, manifest, name) => {
  const box = manifest.boxes[name];
  const a = through(zoom.view, onPhone(manifest, box));
  const b = through(zoom.view, onPhone(manifest, { x: box.x + box.width, y: box.y + box.height }));
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
};

// ----------------------------------------------------------------- beats

describe('how long each beat lasts', () => {
  const ends = F.beats.length - 1;

  it('is 0.1 s, then the line, then 0.2 s, in script order, with no gaps', () => {
    expect(F.beats.map((b) => b.id)).toEqual(voiced.beats.map((b) => b.id));
    expect(F.beats[0].startFrame).toBe(0);
    F.beats.forEach((b, i) => {
      if (i > 0) expect(b.startFrame).toBe(F.beats[i - 1].endFrame);
      if (i < ends) expect(b.endFrame - b.startFrame).toBe(3 + Math.round(voice.lines[b.id].seconds * 30) + 6);
    });
  });

  it('starts each line 0.1 s into its beat and lasts as long as the voice', () => {
    for (const b of F.beats) {
      expect(b.voice.startFrame).toBe(b.startFrame + 3);
      expect(b.voice.endFrame - b.voice.startFrame).toBe(Math.round(voice.lines[b.id].seconds * 30));
    }
  });

  it('runs the end beat until the hop into the icon has landed, plus 1 s', () => {
    const end = beatOf(F, 'end');
    const landed = F.buddy.findIndex((p, f) => f >= end.showFrom && p.stage === 'land');
    expect(landed).toBeGreaterThan(-1);
    expect(F.durationInFrames).toBe(end.endFrame);
    expect(end.endFrame - landed).toBeGreaterThanOrEqual(FPS);
    expect(end.endFrame - landed).toBeLessThanOrEqual(FPS + 2);
  });

  it('never makes a beat longer than its maximum, and refuses a line too long for it, naming the beat', () => {
    // kopi: 4.0 s line + 0.3 s is 4.3 s.
    expect(() => buildTimeline({ script: withBeat('kopi', { maxSeconds: 4.5 }), voice: rampVoice, shots })).not.toThrow();
    expect(() => buildTimeline({ script: withBeat('kopi', { maxSeconds: 4.2 }), voice: rampVoice, shots })).toThrow(named('kopi'));
  });

  it.each([
    ['too short', 0.5],
    ['too long', 8.5],
  ])('refuses a total that is %s, outside 23 to 27 s', (_, seconds) => {
    const lines = { ...rampVoice.lines, kopi: lineOf('Grab a kopi.', seconds) };
    expect(() => buildTimeline({ script: voiced, voice: { ...rampVoice, lines }, shots })).toThrow(/23.27/);
  });

  it('accepts 23 s and refuses a hair under it', () => {
    const lowest = (maxSeconds) => () => buildTimeline({ script: withBeat('kopi', { maxSeconds }, fixtureScript), shots });
    // With no voice a beat lasts its maximum: the fixture's others total 19 s.
    expect(lowest(4)).not.toThrow();
    expect(lowest(3.9)).toThrow(/23.27/);
    expect(lowest(8)).not.toThrow();
    expect(lowest(8.1)).toThrow(/23.27/);
  });
});

// ---------------------------------------------------------- overlap and speed

describe('an app action longer than its beat', () => {
  const acting = (frames, name = 'log-kopi', base = shots) => ({
    ...base,
    [name]: { ...base[name], actionFrames: frames, durationInFrames: Math.max(frames, base[name].durationInFrames) },
  });
  const build = (manifests2, v = rampVoice) => buildTimeline({ script: voiced, voice: v, shots: manifests2 });
  // kopi: a 4.0 s line is a 129-frame beat (189 to 318); 30 frames of the next line is the most it may borrow.
  it('runs on into the next beat by at most 1 s, at rate 1, and the next beat’s visuals start when it ends', () => {
    const t = build(acting(150));
    expect(shotOf(t, 'kopi')).toMatchObject({ startFrame: 189, endFrame: 339, rate: 1 });
    expect(beatOf(t, 'kopi').showTo).toBe(339);
    expect(beatOf(t, 'tomorrow').showFrom).toBe(339);
    expect(shotOf(t, 'tomorrow').startFrame).toBe(339);
    // the full second is still rate 1
    expect(shotOf(build(acting(159)), 'kopi')).toMatchObject({ rate: 1, endFrame: 348 });
  });

  it('leaves the lines and the beats where they were', () => {
    const base = build(shots);
    const slow = build(acting(200));
    expect(slow.beats.map((b) => [b.id, b.startFrame, b.endFrame])).toEqual(base.beats.map((b) => [b.id, b.startFrame, b.endFrame]));
    expect(slow.beats.map((b) => b.voice)).toEqual(base.beats.map((b) => b.voice));
  });

  it('plays at the lowest rate that fits within that second', () => {
    const t = build(acting(200));
    expect(shotOf(t, 'kopi').rate).toBeCloseTo(200 / 159, 8);
    expect(shotOf(t, 'kopi').endFrame).toBe(348);
    expect(shotOf(build(acting(160)), 'kopi').rate).toBeGreaterThan(1);
    expect(shotOf(build(acting(160)), 'kopi').rate).toBeLessThan(1.01);
  });

  // A 4.1 s line is a 132-frame beat with 162 frames of room: 243 is exactly 1.5x.
  const kopi41 = { ...rampVoice, lines: { ...rampVoice.lines, kopi: lineOf('Grab a kopi.', 4.1) } };
  it('allows exactly 1.5x', () => {
    expect(shotOf(build(acting(243), kopi41), 'kopi').rate).toBe(1.5);
  });

  it('refuses more than 1.5x, naming the beat', () => {
    expect(() => build(acting(244), kopi41)).toThrow(named('kopi'));
    expect(() => build(acting(1000), kopi41)).toThrow(named('kopi'));
  });

  it('never plays slower than 1x or faster than 1.5x on any shot', () => {
    for (const s of build(acting(200)).shots) {
      expect(s.rate ?? 1).toBeGreaterThanOrEqual(1);
      expect(s.rate ?? 1).toBeLessThanOrEqual(1.5);
    }
  });

  it('has an action on the last beat held to its own room, with no next line to borrow', () => {
    const script = withBeat('end', { shot: 'period-sheet', segment: undefined, buddy: 'stand' });
    const t = buildTimeline({ script, voice: rampVoice, shots: acting(150, 'period-sheet') });
    expect(shotOf(t, 'end').rate).toBeGreaterThan(1);
    expect(() => buildTimeline({ script, voice: rampVoice, shots: acting(300, 'period-sheet') })).toThrow(named('end'));
  });
});

// ------------------------------------------------------------------ Buddy

describe('the Buddy’s mouth', () => {
  const frames = F.buddy.map((p, frame) => ({ ...p, frame }));
  const lineAt = (frame) => F.beats.find((b) => frame >= b.voice.startFrame && frame < b.voice.endFrame);
  const changes = frames.filter((p) => p.frame === 0 || p.drawing !== F.buddy[p.frame - 1].drawing).map((p) => p.frame);

  it('has one pose for every frame of the video', () => {
    expect(F.buddy).toHaveLength(F.durationInFrames);
  });

  it('is shut on every frame outside a voice line, including the 0.1 s before and 0.2 s after', () => {
    const silent = frames.filter((p) => !lineAt(p.frame));
    expect(silent.length).toBeGreaterThan(30);
    expect(silent.filter((p) => p.mouth !== 0)).toEqual([]);
    for (const b of F.beats) {
      expect(F.buddy[b.startFrame].mouth).toBe(0);
      expect(F.buddy[b.voice.endFrame].mouth).toBe(0);
    }
  });

  it('opens by the line’s loudness on the frame where a drawing starts', () => {
    const starts = changes.filter(lineAt);
    expect(starts.length).toBeGreaterThan(50);
    for (const frame of starts) {
      const b = lineAt(frame);
      expect(F.buddy[frame].mouth).toBeCloseTo(rampVoice.lines[b.id].loudness[frame - b.voice.startFrame], 6);
    }
  });

  it('opens wide for a loud line and not at all for a silent one', () => {
    const loud = (level) =>
      buildTimeline({
        script: voiced,
        voice: { ...voice, lines: Object.fromEntries(Object.entries(voice.lines).map(([id, l]) => [id, { ...l, loudness: Array(Math.round(l.seconds * 30)).fill(level) }])) },
        shots,
      });
    const inLine = (t) => t.beats.flatMap((b) => t.buddy.slice(b.voice.startFrame + 4, b.voice.endFrame - 1));
    expect(Math.min(...inLine(loud(1)).map((p) => p.mouth))).toBeGreaterThan(0.5);
    expect(Math.max(...inLine(loud(0)).map((p) => p.mouth))).toBe(0);
    expect(Math.max(...loud(0.4).buddy.map((p) => p.mouth))).toBeLessThan(Math.max(...loud(0.9).buddy.map((p) => p.mouth)));
  });

  it('keeps its mouth in 0..1', () => {
    for (const { mouth } of F.buddy) {
      expect(mouth).toBeGreaterThanOrEqual(0);
      expect(mouth).toBeLessThanOrEqual(1);
    }
  });

  it('is shut throughout when the build has no voice', () => {
    expect(buildTimeline({ script: fixtureScript, shots }).buddy.filter((p) => p.mouth !== 0)).toEqual([]);
  });

  it('is refused for a voice line with no loudness, naming the beat', () => {
    const { loudness, ...bare } = rampVoice.lines.kopi;
    expect(() => buildTimeline({ script: voiced, voice: { ...rampVoice, lines: { ...rampVoice.lines, kopi: bare } }, shots })).toThrow(named('kopi'));
  });
});

describe('the Buddy’s drawings', () => {
  it('change 12 times a second, held 3 and 2 frames in turn', () => {
    expect(FPS).toBe(30);
    expect(DRAWINGS).toBe(12);
    const changes = F.buddy.map((p, f) => (f === 0 || p.drawing !== F.buddy[f - 1].drawing ? f : -1)).filter((f) => f >= 0);
    for (let i = 1; i < changes.length - 1; i += 1) expect([2, 3]).toContain(changes[i] - changes[i - 1]);
    // 12 a second, so 120 in the first 10 s
    expect(changes.filter((f) => f < 300)).toHaveLength(120);
    // alternating: never two 3s or two 2s in a row
    const gaps = changes.slice(1).map((f, i) => f - changes[i]).slice(0, 80);
    for (let i = 1; i < gaps.length; i += 1) expect(gaps[i]).not.toBe(gaps[i - 1]);
  });

  it('maps drawings to frames 12 a second, with 2 and 3 frame steps', () => {
    expect(frameOfDrawing(0, 30) + 0).toBe(0);
    expect(frameOfDrawing(12, 30)).toBe(30);
    expect(frameOfDrawing(24, 30)).toBe(60);
    for (let d = 0; d < 48; d += 1) expect([2, 3]).toContain(frameOfDrawing(d + 1, 30) - frameOfDrawing(d, 30));
  });

  it('maps frames to drawings 12 a second, never skipping or going back', () => {
    expect(drawingFrom(0, 30) + 0).toBe(0);
    expect(drawingFrom(30, 30) - drawingFrom(0, 30)).toBe(12);
    expect(drawingFrom(90, 30) - drawingFrom(60, 30)).toBe(12);
    const shown = Array.from({ length: 120 }, (_, f) => drawingFrom(f, 30));
    for (let f = 1; f < shown.length; f += 1) expect([0, 1]).toContain(shown[f] - shown[f - 1]);
    // each drawing after the first is held 2 or 3 frames
    const runs = [];
    let run = 1;
    for (let f = 1; f < shown.length; f += 1) {
      if (shown[f] === shown[f - 1]) run += 1;
      else {
        runs.push(run);
        run = 1;
      }
    }
    for (const held of runs.slice(1)) expect([2, 3]).toContain(held);
  });
});

describe('the Buddy’s blinks', () => {
  const R2 = buildR();
  const blinks = R2.buddy.map((p, f) => ({ ...p, f })).filter((p) => p.blink);

  it('happen now and then', () => {
    expect(blinks.length).toBeGreaterThan(5);
  });

  it('never fall inside the first word of a line', () => {
    for (const b of R2.beats) {
      const [first] = rVoice.lines[b.id].words;
      const from = b.voice.startFrame + Math.round(first.start * 30);
      const to = b.voice.startFrame + Math.round(first.end * 30);
      expect(R2.buddy.slice(from, to).filter((p) => p.blink)).toEqual([]);
    }
  });

  it('never fall while it is walking', () => {
    const walking = R2.buddy.filter((p) => p.walking === true || p.walk === true);
    expect(walking.filter((p) => p.blink)).toEqual([]);
  });
});

describe('the Buddy’s size and place', () => {
  const frames = R.buddy.map((p, f) => ({ ...p, f }));

  it('is about 240 px wide at rest', () => {
    expect(REST_WIDTH).toBeGreaterThanOrEqual(230);
    expect(REST_WIDTH).toBeLessThanOrEqual(250);
    const standing = frames.filter((p) => p.action === 'stand' && p.f > beatOf(R, 'hook').endFrame && p.f < beatOf(R, 'end').startFrame);
    expect(standing.length).toBeGreaterThan(100);
    for (const p of standing) {
      expect(p.width).toBeGreaterThanOrEqual(REST_WIDTH * 0.95);
      expect(p.width).toBeLessThanOrEqual(REST_WIDTH * 1.05);
    }
  });

  it('is about 400 px wide for the hook’s peek and the hop into the icon', () => {
    expect(CLOSE_WIDTH).toBeGreaterThanOrEqual(380);
    expect(CLOSE_WIDTH).toBeLessThanOrEqual(420);
    const hook = beatOf(R, 'hook');
    const end = beatOf(R, 'end');
    expect(Math.max(...R.buddy.slice(hook.startFrame, hook.endFrame).map((p) => p.width))).toBeGreaterThanOrEqual(380);
    expect(R.buddy[R.durationInFrames - 1].width).toBeGreaterThanOrEqual(380);
    expect(R.buddy[R.durationInFrames - 1].width).toBeLessThanOrEqual(420);
    expect(Math.max(...R.buddy.slice(end.startFrame, end.endFrame).map((p) => p.width))).toBeLessThanOrEqual(420);
  });

  it('gives each beat its own spot: the Buddy does not stand in one place throughout', () => {
    const spots = new Set(
      R.beats.filter((b) => !['hook', 'end'].includes(b.id)).map((b) => Math.round(R.buddy[b.endFrame - 2].x / 20)),
    );
    expect(spots.size).toBeGreaterThan(2);
  });

  it('never covers the caption band, on any frame', () => {
    for (const p of frames) expect(meets(rect(boxOf(p)), CAPTION_BAND), `frame ${p.f}`).toBe(false);
  });

  // Known failure, see BLACKBOX_FINDINGS.md. Bug 1.
  it.fails('stays inside the safe area, on every frame', () => {
    for (const p of frames) expect(inside(rect(boxOf(p)), SAFE), `frame ${p.f}`).toBe(true);
  });

  // Known failure, see BLACKBOX_FINDINGS.md. Bug 2.
  it.fails('never covers a zoom target from the moment it is in focus to the end of its beat', () => {
    const targets = R.zooms.filter((z) => z.target);
    expect(targets.length).toBeGreaterThan(4);
    for (const zoom of targets) {
      const focus = shownBox(zoom, manifests[zoom.shot], zoom.target);
      const beat = beatOf(R, zoom.beatId);
      for (let f = zoom.endFrame; f < beat.endFrame; f += 1) {
        expect(meets(rect(boxOf(R.buddy[f])), focus), `${zoom.beatId} ${zoom.target} frame ${f}`).toBe(false);
      }
    }
  });

  it('never covers the count-up figure while it shows', () => {
    const { countUp } = R;
    for (let f = countUp.startFrame; f < countUp.endFrame; f += 1) {
      expect(meets(rect(boxOf(R.buddy[f])), rect(COUNT_UP_BOX)), `frame ${f}`).toBe(false);
    }
  });

  it('is refused when a zoom target is where it would stand, naming the beat', () => {
    const tall = withShot('log-kopi', { boxes: { ...shots['log-kopi'].boxes, homeHero: { x: 331, y: 500, width: 508, height: 420 } } });
    expect(buildF({ shots: tall })).toThrow(named('kopi'));
  });
});

// ----------------------------------------------------------- camera and tilt

describe('the phone’s tilt', () => {
  it('is flat on every frame from a zoom target coming into focus to the end of its beat', () => {
    const targets = R.zooms.filter((z) => z.target);
    expect(targets.length).toBeGreaterThan(4);
    for (const zoom of targets) {
      const { endFrame } = beatOf(R, zoom.beatId);
      for (let f = zoom.startFrame; f < endFrame; f += 1) {
        expect(tiltAt(R.tilts, f), `${zoom.beatId} frame ${f}`).toEqual({ x: 0, y: 0 });
      }
    }
  });

  it('flies in tilted at the number beat', () => {
    const number = beatOf(R, 'number');
    const first = Math.max(...Array.from({ length: 20 }, (_, i) => Math.abs(tiltAt(R.tilts, number.startFrame + i).x) + Math.abs(tiltAt(R.tilts, number.startFrame + i).y)));
    expect(first).toBeGreaterThan(5);
  });

  it('is flat on every frame after the number beat’s fly-in', () => {
    const { startFrame, endFrame } = R.tilts[0];
    expect(startFrame).toBe(beatOf(R, 'number').startFrame);
    for (let f = endFrame; f < R.durationInFrames; f += 1) {
      expect(tiltAt(R.tilts, f), `frame ${f}`).toEqual({ x: 0, y: 0 });
    }
  });
});

describe('the camera maths', () => {
  it('maps a point through a view by scale then offset', () => {
    expect(through({ x: 10, y: 20, scale: 2 }, { x: 3, y: 4 })).toEqual({ x: 16, y: 28 });
    expect(through({ x: 0, y: 0, scale: 1 }, { x: 7, y: 9 })).toEqual({ x: 7, y: 9 });
  });

  it('puts a point on the recorded phone in proportion to the clip', () => {
    const { width, height } = shots['home-d'];
    const a = onPhone(shots['home-d'], { x: 0, y: 0 });
    const b = onPhone(shots['home-d'], { x: width, y: height });
    const c = onPhone(shots['home-d'], { x: width / 2, y: height / 2 });
    expect(c.x).toBeCloseTo((a.x + b.x) / 2, 6);
    expect(c.y).toBeCloseTo((a.y + b.y) / 2, 6);
    expect((b.y - a.y) / (b.x - a.x)).toBeCloseTo(height / width, 6);
    expect(inside({ left: a.x, top: a.y, right: b.x, bottom: b.y }, { left: 0, top: 0, right: 1080, bottom: 1920 })).toBe(true);
  });

  it('keeps the safe area on the canvas and the caption band inside it', () => {
    expect(SAFE.left).toBeGreaterThanOrEqual(0);
    expect(SAFE.right).toBeLessThanOrEqual(1080);
    expect(SAFE.top).toBeGreaterThanOrEqual(0);
    expect(SAFE.bottom).toBeLessThanOrEqual(1920);
    expect(inside(CAPTION_BAND, SAFE)).toBe(true);
  });

  it('starts at rest, and a zoom target in focus is bigger than at rest', () => {
    expect(cameraAt(R.zooms, 0)).toEqual(REST);
    const zoom = R.zooms.find((z) => z.target === 'remainingLine');
    expect(cameraAt(R.zooms, zoom.endFrame).scale).toBeGreaterThan(REST.scale);
  });
});

// ------------------------------------------------------- everything inside SAFE

describe('the layout', () => {
  it('keeps the HUD frame inside the safe area, with no words or figures', () => {
    const hud = hudFrame();
    const strings = [];
    (function walk(v) {
      if (typeof v === 'string') strings.push(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    })(hud);
    for (const s of strings) expect(s).toMatch(/^[a-z-]{1,12}$/);
    for (const l of hud.lines) {
      for (const x of [l.x1, l.x2]) expect(x >= SAFE.left && x <= SAFE.right).toBe(true);
      for (const y of [l.y1, l.y2]) expect(y >= SAFE.top && y <= SAFE.bottom).toBe(true);
    }
    expect(hud.lines.length).toBeGreaterThanOrEqual(8);
  });

  it('keeps every flying card inside the safe area, clear of the caption band and of the zoomed focus', () => {
    expect(R.flyingCards.length).toBeGreaterThan(0);
    for (const card of R.flyingCards) {
      for (let f = card.startFrame; f <= card.endFrame; f += 1) {
        const at = flyingAt(card, f);
        const box = { left: at.left, top: at.top, right: at.left + at.width, bottom: at.top + at.height };
        expect(inside(box, SAFE), `${card.beatId} frame ${f}`).toBe(true);
        expect(meets(box, CAPTION_BAND), `${card.beatId} frame ${f}`).toBe(false);
      }
    }
  });

  it('keeps every card clear of the caption band and inside the safe area', () => {
    expect(R.cards.length).toBeGreaterThan(0);
    for (const card of R.cards) {
      const box = rect(card.at);
      expect(inside(box, SAFE), card.beatId).toBe(true);
      expect(meets(box, CAPTION_BAND), card.beatId).toBe(false);
    }
  });

  it('keeps every kinetic word inside the safe area, clear of the caption band and the focus', () => {
    for (const k of R.kinetic) {
      expect(inside(rect(k.box), SAFE), k.beatId).toBe(true);
      expect(meets(rect(k.box), CAPTION_BAND), k.beatId).toBe(false);
      for (const zoom of R.zooms.filter((z) => z.beatId === k.beatId && z.target && z.endFrame < k.endFrame)) {
        expect(meets(rect(k.box), shownBox(zoom, manifests[zoom.shot], zoom.target)), k.beatId).toBe(false);
      }
    }
  });

  it('keeps the count-up inside the safe area', () => {
    expect(inside(rect(COUNT_UP_BOX), SAFE)).toBe(true);
  });

  it('keeps the end card title inside the safe area, above the caption band', () => {
    expect(inside(rect(END_TITLE_BOX), SAFE)).toBe(true);
    expect(meets(rect(END_TITLE_BOX), CAPTION_BAND)).toBe(false);
  });
});

// -------------------------------------------------------------------- banners

describe('the notification banners', () => {
  const banners = R.banners;

  it('hold exactly the server’s title and text, morning then night', () => {
    expect(banners.map(({ time, title, body }) => ({ time, title, body }))).toEqual([
      { time: 'morning', ...notifications.morning },
      { time: 'night', ...notifications.night },
    ]);
    expect(banners.every((b) => b.beatId === 'notifications')).toBe(true);
  });

  it('are shown inside the safe area, clear of the caption band', () => {
    const boxes = bannerBoxes(banners);
    const list = Array.isArray(boxes) ? boxes : Object.values(boxes);
    expect(list.length).toBeGreaterThanOrEqual(2);
    for (const b of list) {
      const box = rect(b.box ?? b.at ?? b);
      expect(inside(box, SAFE)).toBe(true);
      expect(meets(box, CAPTION_BAND)).toBe(false);
    }
  });

  it('keep the server’s money exactly as written', () => {
    const title = '$1,234.50 past this month’s budget';
    expect(buildR({ notifications: { ...notifications, morning: { ...notifications.morning, title } } }).banners[0].title).toBe(title);
  });

  it.each([
    ['text', { body: 'Nothing was logged yesterday; add anything you spent and this will update. '.repeat(2) }],
    ['title', { title: '$22.50 to spend today, and more besides, '.repeat(3) }],
    ['unbroken text', { body: 'W'.repeat(80) }],
  ])('refuse a %s too long for two lines, naming the beat, rather than cut it', (_, changes) => {
    expect(() => buildR({ notifications: { ...notifications, morning: { ...notifications.morning, ...changes } } })).toThrow(named('notifications'));
  });

  it.each([
    ['no response', undefined],
    ['a null response', null],
    ['no night message', { morning: notifications.morning }],
    ['no morning message', { night: notifications.night }],
    ['a blank text', { ...notifications, night: { ...notifications.night, body: '   ' } }],
    ['a blank title', { ...notifications, morning: { ...notifications.morning, title: '' } }],
    ['a list for a title', { ...notifications, morning: { ...notifications.morning, title: ['$22.50 to spend today'] } }],
    ['a number for a text', { ...notifications, night: { ...notifications.night, body: 12 } }],
    ['an object for the response', 'text'],
  ])('are refused with %s, naming the beat', (_, messages) => {
    expect(() => buildR({ notifications: messages })).toThrow(named('notifications'));
  });
});

// ------------------------------------------------------------------- count-up

describe('the count-up’s “+$”', () => {
  const budgets = (from, to) =>
    withShot('home-d1', {
      figures: { ...shots['home-d1'].figures, budget: to },
      previous: { ...shots['home-d1'].previous, budget: from },
    });
  const gain = (from, to) => buildTimeline({ script: voiced, voice: rampVoice, shots: budgets(from, to) }).countUp.gainText;

  it('is the rise from D’s budget to D+1’s, in whole cents', () => {
    expect(F.countUp.gainText).toBe('+$1.59');
    expect(F.countUp).toMatchObject({ fromText: '$20.91', toText: '$22.50' });
  });

  it.each([
    [20.1, 20.4, '+$0.30'],
    [0.7, 0.8, '+$0.10'],
    [0.1, 0.3, '+$0.20'],
    [1.1, 1.4, '+$0.30'],
    [20, 1020, '+$1,000.00'],
  ])('has no float drift: %s to %s is %s', (from, to, text) => {
    expect(gain(from, to)).toBe(text);
  });

  it.each([
    ['no rise', 22.5, 22.5],
    ['a fall', 22.5, 20.91],
    ['a rise too small to show a cent', 20.904, 20.9049],
    ['a fall of a hair that would read -0.00', 20.91, 20.9099999],
  ])('is refused with %s, so it is never “+$-0.00”', (_, from, to) => {
    expect(() => gain(from, to)).toThrow();
  });

  it.each([[NaN], [Infinity], [null], [undefined], [[22.5]], [{}]])('is refused when D+1’s budget is %o', (to) => {
    expect(() => gain(20.91, to)).toThrow();
  });

  it('starts on D’s figure, only climbs, and lands exactly on D+1’s', () => {
    const { countUp } = F;
    const shown = Array.from({ length: countUp.endFrame - countUp.startFrame }, (_, i) => countAt(countUp, countUp.startFrame + i));
    expect(shown[0]).toBe(countUp.fromText);
    expect(shown.at(-1)).toBe(countUp.toText);
    const cents = shown.map((t) => Number(t.replace(/[$.,]/g, '')));
    expect(cents).toEqual([...cents].sort((a, b) => a - b));
  });

  it('plays its pop cue on the frame the “+$” appears', () => {
    expect(F.cues.filter((c) => c.type === 'pop').map((c) => c.frame)).toEqual([F.countUp.gainFrame]);
  });
});

// ----------------------------------------------------------------- refusals

describe('what the build refuses, naming the beat', () => {
  const buildS = (script, extra = {}) => () => buildTimeline({ script, voice: rampVoice, shots, ...extra });

  it.each(['spoken', 'caption', 'shot', 'buddy'])('refuses a blank %s', (field) => {
    for (const value of ['', '   ', undefined, null, ['a'], 7, {}]) {
      expect(buildS(withBeat('kopi', { [field]: value })), `${field}=${JSON.stringify(value)}`).toThrow(named('kopi'));
    }
  });

  it('refuses an unknown shot', () => {
    expect(buildS(withBeat('streak', { shot: 'home-d2' }))).toThrow(named('streak'));
  });

  it('refuses an unknown segment, and a segment the recording lacks', () => {
    expect(buildS(withBeat('tomorrow', { segment: 'countdown' }))).toThrow(named('tomorrow'));
    expect(buildF({ shots: withShot('home-d1', { segments: {} }) })).toThrow(named('tomorrow'));
  });

  it.each(['fly', 'Peek', 'constructor', '', 'stand '])('refuses the unknown Buddy action %j', (buddy) => {
    expect(buildS(withBeat('kopi', { buddy }))).toThrow(named('kopi'));
  });

  it.each(['peek', 'hopOnto', 'catchAndToss', 'jump', 'stand', 'ringBell', 'wave', 'hopIntoIcon'])('allows the action %s', (buddy) => {
    expect(buildTimeline({ script: withBeat('kopi', { buddy }, fixtureScript) }).beats.find((b) => b.id === 'kopi').buddy).toBe(buddy);
  });

  it('refuses a missing voice line', () => {
    const { kopi, ...rest } = rampVoice.lines;
    expect(buildS(voiced, { voice: { ...rampVoice, lines: rest } })).toThrow(named('kopi'));
  });

  it('refuses a recording that is missing for a beat', () => {
    const { 'home-d': gone, ...rest } = shots;
    expect(buildS(voiced, { shots: rest })).toThrow(named('number'));
  });

  it.each([
    ['Only $5 left.'],
    ['It costs 1.80.'],
    ['Five dollars left.'],
    ['Save eighty cents.'],
    ['You have SGD left.'],
    ['The 20th, with 40 to spend.'],
    ['Bills are 12 dollars.'],
  ])('refuses an amount in the spoken text: %s', (spoken) => {
    expect(buildS(withBeat('number', { spoken }, fixtureScript), { voice: undefined })).toThrow(named('number'));
  });

  it('allows ordinal dates in the spoken text', () => {
    const dates = 'The 1st, 2nd, 3rd, 11th, 21st and 20th.';
    expect(() => buildTimeline({ script: withBeat('number', { spoken: dates, caption: dates }, fixtureScript), shots })).not.toThrow();
  });

  it('refuses a respelling that changes the word count, and allows one for one', () => {
    const base = withBeat('kopi', { spoken: 'Grab a koh-pee.', caption: 'Grab a kopi.' }, fixtureScript);
    expect(() => buildTimeline({ script: base, shots })).not.toThrow();
    expect(() => buildTimeline({ script: withBeat('kopi', { spoken: 'Grab a koh pee.', caption: 'Grab a kopi.' }, fixtureScript), shots })).toThrow(named('kopi'));
    expect(() => buildTimeline({ script: withBeat('kopi', { spoken: 'Grab kopi.', caption: 'Grab a kopi.' }, fixtureScript), shots })).toThrow(named('kopi'));
  });

  it('refuses a huge line, never speeding it up or cutting it off', () => {
    const huge = 'go '.repeat(500).trim();
    expect(buildS(withBeat('kopi', { spoken: huge, caption: huge }), { voice: undefined })).toThrow();
  });

  it.each([[undefined], ['7'], [0], [-1], [NaN], [Infinity], [null], [[3]]])('refuses a maximum of %j', (maxSeconds) => {
    expect(buildS(withBeat('kopi', { maxSeconds }))).toThrow(named('kopi'));
  });

  it.each([[[]], [undefined], [null], ['hook'], [{}]])('refuses a script whose beats are %j', (beats) => {
    expect(() => buildTimeline({ script: { ...voiced, beats } })).toThrow();
  });

  it.each([[undefined], [null], ['script'], [[]]])('refuses a script that is %j', (script) => {
    expect(() => buildTimeline({ script })).toThrow();
  });

  it('refuses a beat with no id', () => {
    expect(() => buildTimeline({ script: withBeat('kopi', { id: '' }) })).toThrow();
  });
});

describe('music levels', () => {
  const buildM = (musicLevel, music = '834') => () => buildTimeline({ script: { ...realScript, musicLevel, music }, voice: rVoice, shots: manifests, notifications });

  it('lists 8, 11 and 14 as the levels', () => {
    const text = JSON.stringify(MUSIC_LEVELS);
    for (const level of [8, 11, 14]) expect(text).toContain(String(level));
    expect(text).not.toMatch(/\b(9|10|12|13)\b/);
  });

  it.each([8, 11, 14])('allows %i', (level) => {
    expect(buildM(level)).not.toThrow();
  });

  it.each([9, 0, -8, 8.5, 15, '8', [8], true, NaN, {}])('refuses a level of %j, naming it', (level) => {
    expect(buildM(level)).toThrow(/music/i);
  });

  it('allows none, with no level picked', () => {
    expect(buildM(null)).not.toThrow();
    expect(buildM(undefined)).not.toThrow();
  });
});

describe('checkScript on its own', () => {
  it('accepts the real script', () => {
    expect(() => checkScript(realScript)).not.toThrow();
  });

  it('accepts the fixture script', () => {
    expect(() => checkScript(fixtureScript)).not.toThrow();
  });

  it.each([
    ['a blank line', { spoken: ' ' }],
    ['an unknown shot', { shot: 'nowhere' }],
    ['an unknown Buddy action', { buddy: 'dance' }],
    ['an amount', { spoken: 'Only $5 left.', caption: 'Only $5 left.' }],
    ['a respelling that changes the count', { spoken: 'Grab a koh pee.', caption: 'Grab a kopi.' }],
  ])('refuses %s, naming the beat', (_, changes) => {
    expect(() => checkScript(withBeat('kopi', changes, fixtureScript))).toThrow(named('kopi'));
  });

  it.each([[undefined], [null], [7], ['x'], [{ beats: 'x' }]])('refuses %j rather than crash on it', (script) => {
    expect(() => checkScript(script)).toThrow();
  });
});

// ------------------------------------------------------------------- captions

describe('captions and the SRT', () => {
  it('give the end beat no caption page on screen, and the SRT still has its line', () => {
    const pages = R.captions.filter((p) => p.beatId === 'end');
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.every((p) => p.onScreen === false)).toBe(true);
    expect(R.captions.filter((p) => p.beatId !== 'end').every((p) => p.onScreen !== false)).toBe(true);
    const srt = toSrt(R.captions, R.fps);
    expect(srt).toContain('Broke No More.');
    for (const b of realScript.beats) expect(srt).toContain(b.caption.split(' ').slice(0, 2).join(' '));
  });

  it('keep each word’s punctuation, timed by that word', () => {
    const caption = 'Go now? Kopi, 20th…';
    const line = lineOf(caption, 6);
    line.words = [
      { text: 'Go', start: 0.1, end: 0.4 },
      { text: 'now?', start: 0.4, end: 1.1 },
      { text: 'Kopi,', start: 1.5, end: 2.0 },
      { text: '20th…', start: 3.0, end: 4.0 },
    ];
    const t = buildTimeline({
      script: withBeat('tomorrow', { spoken: caption, caption }),
      voice: { ...voice, lines: { ...voice.lines, tomorrow: line } },
      shots,
    });
    const words = t.captions.filter((p) => p.beatId === 'tomorrow').flatMap((p) => p.words);
    expect(words.map((w) => w.text)).toEqual(['Go', 'now?', 'Kopi,', '20th…']);
    const start = beatOf(t, 'tomorrow').voice.startFrame;
    expect(words.map((w) => [w.startFrame - start, w.endFrame - start])).toEqual([
      [3, 12],
      [12, 33],
      [45, 60],
      [90, 120],
    ]);
  });

  it('show the script’s own spelling for every real caption', () => {
    for (const b of realScript.beats) {
      const shown = R.captions.filter((p) => p.beatId === b.id).flatMap((p) => p.words.map((w) => w.text));
      expect(shown.join(' ')).toBe(b.caption);
    }
  });

  it('leave pages inside their beat and never overlapping', () => {
    R.captions.forEach((p, i) => {
      const b = beatOf(R, p.beatId);
      expect(p.startFrame).toBeGreaterThanOrEqual(b.startFrame);
      expect(p.endFrame).toBeLessThanOrEqual(b.endFrame);
      if (i > 0) expect(p.startFrame).toBeGreaterThanOrEqual(R.captions[i - 1].endFrame);
    });
  });

  it('give the end card’s title word by word on the voice', () => {
    const words = titleWords(R);
    expect(words.map((w) => w.text).join(' ')).toBe('Broke No More');
    const spoken = R.captions.filter((p) => p.beatId === 'end').flatMap((p) => p.words);
    expect(words.map((w) => w.startFrame)).toEqual(spoken.map((w) => w.startFrame));
  });

  it.each([
    ['no words', undefined],
    ['too few words', [{ text: 'Grab', start: 0, end: 0.3 }]],
    ['a word with no timing', ['Grab', 'a', 'kopi.'].map((text) => ({ text }))],
    ['a list for words', 'Grab a kopi.'],
  ])('refuses a voice line with %s, naming the beat', (_, words) => {
    const line = { ...rampVoice.lines.kopi, words };
    expect(() => buildTimeline({ script: voiced, voice: { ...rampVoice, lines: { ...rampVoice.lines, kopi: line } }, shots })).toThrow(named('kopi'));
  });
});

// -------------------------------------------------------------------- motion

describe('movement and kinetic type', () => {
  it('gives every beat except the end at least one moving element besides the Buddy and captions', () => {
    const without = beatsWithoutMotion(R).map((x) => x?.id ?? x);
    expect(without.filter((id) => id !== 'end')).toEqual([]);
    for (const b of R.beats.filter((x) => x.id !== 'end')) expect(size(motionOf(R, b.id)), b.id).toBeGreaterThan(0);
  });

  it('spots a beat with nothing moving', () => {
    const bare = { ...R, kinetic: [], flyingCards: [], drops: [], cards: [], banners: [], zooms: [], taps: [], tilts: [], countUp: null };
    const without = beatsWithoutMotion(bare).map((x) => x?.id ?? x);
    expect(without.length).toBeGreaterThan(0);
  });

  it('is one or two of the beat’s own spoken words, never a figure', () => {
    expect(R.kinetic.length).toBeGreaterThan(3);
    for (const k of R.kinetic) {
      const own = realScript.beats.find((b) => b.id === k.beatId).caption.replace(/[?.,:…!]/g, '').toLowerCase().split(/\s+/);
      const words = k.text.toLowerCase().split(/\s+/);
      expect(words.length).toBeGreaterThanOrEqual(1);
      expect(words.length).toBeLessThanOrEqual(2);
      for (const w of words) expect(own, `${k.beatId}: ${k.text}`).toContain(w);
      expect(k.text).not.toMatch(/[\d$%]/);
    }
  });

  it('has no kinetic type on the end beat, and keeps it inside its beat', () => {
    expect(R.kinetic.some((k) => k.beatId === 'end')).toBe(false);
    for (const k of R.kinetic) {
      const b = beatOf(R, k.beatId);
      expect(k.startFrame).toBeGreaterThanOrEqual(b.startFrame);
      expect(k.endFrame).toBeLessThanOrEqual(b.endFrame);
    }
  });
});

// --------------------------------------------------------------------- music

describe('the music under the voice', () => {
  const at = (level, levelDb) => buildTimeline({
    script: { ...realScript, musicLevel: level },
    voice: { voice: realScript.voice, lines: rLines(levelDb) },
    shots: manifests,
    notifications,
  });
  const during = (t, f) => musicGainDb(t.music, f);
  const lineGains = (t) => t.beats.flatMap((b) => Array.from({ length: b.voice.endFrame - b.voice.startFrame }, (_, i) => during(t, b.voice.startFrame + i)));

  it('sits at one steady gain across every line', () => {
    const gains = lineGains(R);
    expect(Math.max(...gains) - Math.min(...gains)).toBeLessThan(0.25);
  });

  it('is 3 dB quieter at 11 than at 8, and 6 dB quieter at 14', () => {
    const base = lineGains(at(8))[0];
    expect(lineGains(at(11))[0]).toBeCloseTo(base - 3, 1);
    expect(lineGains(at(14))[0]).toBeCloseTo(base - 6, 1);
  });

  it('follows the measured voice level: a louder voice gets louder music at the same level', () => {
    expect(lineGains(at(8, -16))[0] - lineGains(at(8, -20))[0]).toBeCloseTo(4, 0);
  });

  it('does not drop under a quieter line', () => {
    const lines = rLines();
    lines.kopi = { ...lines.kopi, levelDb: -32 };
    const t = buildTimeline({ script: realScript, voice: { voice: realScript.voice, lines }, shots: manifests, notifications });
    const gains = t.beats.map((b) => during(t, b.voice.startFrame + 5));
    expect(Math.max(...gains) - Math.min(...gains)).toBeLessThan(0.25);
    expect(Math.abs(gains[0] - lineGains(R)[0])).toBeLessThan(1.5);
  });

  // Shaun, 2026-12-16 (v2-26): between lines the music may rise up to about 2 dB, no more.
  it('stays nearly steady between lines (v2-22, v2-26): it rises no more than 2 dB', () => {
    const first = R.beats[0].voice.startFrame;
    const last = R.beats.at(-2).voice.endFrame;
    const all = Array.from({ length: last - first }, (_, i) => during(R, first + i));
    expect(Math.max(...all) - Math.min(...all)).toBeLessThanOrEqual(2);
  });

  it('has a volume Remotion can play: 0..1 on every frame', () => {
    for (let f = 0; f < R.durationInFrames; f += 1) {
      const v = musicVolume(R.music, f);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('is absent when the script names no track', () => {
    expect(buildTimeline({ script: { ...realScript, music: null, musicLevel: null }, voice: rVoice, shots: manifests, notifications }).music).toBeNull();
  });

  it('makes one master named for no level once the script picks, three while it does not', () => {
    expect(R.masters).toHaveLength(1);
    expect(at(null).masters).toHaveLength(3);
  });

  it('plays a quieter copy of a track from its own file name', () => {
    const copy = quietCopy('generated/music/834.mp3');
    expect(typeof copy).toBe('string');
    expect(copy).not.toBe('generated/music/834.mp3');
    expect(quietCopy('generated/music/834.mp3')).toBe(copy);
  });
});

// ----------------------------------------------------------- the rest of the build

describe('the review stills', () => {
  it('are named, unique and on frames inside the video', () => {
    const stills = reviewFrames(R);
    expect(stills.length).toBeGreaterThan(8);
    expect(new Set(stills.map((s) => s.name)).size).toBe(stills.length);
    for (const s of stills) {
      expect(Number.isInteger(s.frame)).toBe(true);
      expect(s.frame).toBeGreaterThanOrEqual(0);
      expect(s.frame).toBeLessThan(R.durationInFrames);
    }
  });
});

describe('the same inputs', () => {
  it('give the same timeline every time (a pure function)', () => {
    expect(buildR()).toEqual(buildR());
  });

  it('are not changed by the build', () => {
    const before = JSON.stringify([realScript, rVoice, manifests, notifications]);
    buildR();
    expect(JSON.stringify([realScript, rVoice, manifests, notifications])).toBe(before);
  });
});
