// The Buddy hops into the icon tile and becomes the icon, and the end card is
// only the icon and "Broke No More" (ticket 08).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { iconSvg } from '../../frontend/scripts/icon-art.mjs';
import { toSrt } from '../src/captions/srt.js';
import { REST_BOX } from '../src/buddy/art.js';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { CAPTION_BAND, SAFE } from '../src/timeline/camera.js';
import { END_TITLE_BOX, ICON_SCALE, iconTile, titleWords } from '../src/timeline/endCard.js';
import { CLOSE_WIDTH } from '../src/timeline/pieces/actions.js';
import friends from './fixtures/friends.json';
import notifications from './fixtures/notifications.json';
import shots from './fixtures/shots.json';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

const lines = Object.fromEntries(Object.entries(voice.lines).map(([id, l]) => [id, { ...l, loudness: Array(Math.round(l.seconds * 30)).fill(1) }]));
const beats = voiced.beats.map((b) => (b.id === 'streak' ? { ...b, shot: 'friends', segment: undefined } : b));
const timeline = buildTimeline({ script: { ...voiced, beats }, voice: { ...voice, lines }, shots: { ...shots, friends }, notifications });
const { fps } = timeline;
const end = timeline.beats.find((b) => b.id === 'end');
const at = (frame) => timeline.buddy[frame];
const landed = timeline.buddy.findIndex((p, f) => f >= end.showFrom && p.stage === 'land');

describe('the last beat', () => {
  it('lands the hop as the voice finishes and holds 1 s after the landing', () => {
    expect(landed).toBeGreaterThanOrEqual(end.voice.endFrame);
    expect(landed).toBeLessThanOrEqual(end.voice.endFrame + 2);
    expect(timeline.durationInFrames).toBe(end.endFrame);
    expect(end.endFrame - landed).toBeGreaterThanOrEqual(fps);
    expect(end.endFrame - landed).toBeLessThanOrEqual(fps + 2);
  });

  it('plays the soft landing sound on the landing', () => {
    expect(timeline.cues.some((c) => c.type === 'land' && c.frame === landed)).toBe(true);
  });
});

// The icon's own placing of its wallet on the tile, read from the icon module.
function placing() {
  // The translation is where the grid's middle lands, on the 1024 tile.
  const [, dx, dy, scale] = iconSvg({ shape: 'squircle' }).match(/<g transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)/).map(Number);
  return { dx, dy, scale };
}

describe('the Buddy becoming the icon', () => {
  const last = at(timeline.durationInFrames - 1);

  it('ends close-up sized, pulled in, as the icon art with no offset', () => {
    expect(last.width).toBeCloseTo(CLOSE_WIDTH, 0);
    expect(last.pull).toBe(1);
    expect(last).toMatchObject({ mouth: 0, bounce: 0, blink: false });
    expect([last.air, last.stretch, last.stage]).toEqual([undefined, undefined, undefined]);
    expect(last.lean ?? 0).toBe(0);
  });

  it('puts every part of the wallet where the icon puts it on the tile', () => {
    const tile = iconTile(CLOSE_WIDTH);
    const { dx, dy, scale } = placing();
    expect(ICON_SCALE).toBeCloseTo(scale, 6);
    // A point on the wallet's grid: where the icon draws it, and where the Buddy does.
    const grid = { x: 300, y: 700 };
    const icon = { x: tile.left + ((dx + (grid.x - 512) * scale) * tile.size) / 1024, y: tile.top + ((dy + (grid.y - 512) * scale) * tile.size) / 1024 };
    const unit = last.width / REST_BOX.width;
    const buddy = { x: last.x + (grid.x - REST_BOX.x - REST_BOX.width / 2) * unit, y: last.y - (REST_BOX.y + REST_BOX.height - grid.y) * unit };
    expect(buddy.x).toBeCloseTo(icon.x, 0);
    // The box's bottom is the grid's 968.
    expect(buddy.y - (968 - REST_BOX.y - REST_BOX.height) * unit).toBeCloseTo(icon.y, 0);
  });

  it('pulls its limbs and face in over the drawings after it lands', () => {
    const pulls = [landed, landed + 3, landed + 6, landed + 9].map((f) => at(f).pull ?? 0);
    expect(pulls[0]).toBeGreaterThan(0);
    expect(pulls).toEqual([...pulls].sort((a, b) => a - b));
    expect(pulls.at(-1)).toBe(1);
  });

  it('stays inside the safe area, clear of the title and the captions', () => {
    for (let f = end.showFrom; f < end.endFrame; f += 1) {
      const { x, y, width } = at(f);
      const h = (width * REST_BOX.height) / REST_BOX.width;
      expect(x - width / 2).toBeGreaterThanOrEqual(SAFE.left);
      expect(x + width / 2).toBeLessThanOrEqual(SAFE.right);
      expect(y - h).toBeGreaterThanOrEqual(END_TITLE_BOX.bottom);
      expect(y).toBeLessThan(CAPTION_BAND.top);
    }
  });
});

describe('the end card', () => {
  it('gives the title word by word on the voice, without its full stop', () => {
    const words = titleWords(timeline);
    expect(words.map((w) => w.text)).toEqual(['Link', 'in', 'bio']);
    expect(words.map((w) => w.startFrame)).toEqual(timeline.captions.filter((p) => p.beatId === 'end').flatMap((p) => p.words).map((w) => w.startFrame));
  });

  it('shows no caption page, and the SRT still has the line', () => {
    const pages = timeline.captions.filter((p) => p.beatId === 'end');
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.every((p) => p.onScreen === false)).toBe(true);
    expect(timeline.captions.filter((p) => p.beatId !== 'end').every((p) => p.onScreen !== false)).toBe(true);
    expect(toSrt(timeline.captions, fps)).toContain('Link in bio.');
  });

  it('carries no URL, figure or other words', () => {
    const source = readFileSync(new URL('../src/layers/EndCardLayer.jsx', import.meta.url), 'utf8');
    expect(source).not.toMatch(/https?:|\.com|\.app|\$\d|Free for|without signing|Link in bio/i);
  });
});
