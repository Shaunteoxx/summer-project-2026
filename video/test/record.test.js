import { describe, expect, it } from 'vitest';
import { checkScreen, formatMoney, screenText } from '../scripts/record/figures.js';
import { retime, toClipBox } from '../scripts/record/retime.js';

describe('retime', () => {
  // Captured at odd moments, in seconds. The clip starts at 10.0.
  const captured = [9.9, 10.0, 10.05, 10.21, 10.22, 10.4];

  it('gives each 30 fps frame the last capture at or before it', () => {
    // frames at 10.000, 10.033, 10.067, 10.100, 10.133, 10.167, 10.200, 10.233
    expect(retime(captured, { start: 10, frames: 8, fps: 30 })).toEqual([1, 1, 2, 2, 2, 2, 2, 4]);
  });

  it('holds the last capture when the screen stops changing', () => {
    expect(retime(captured, { start: 10.39, frames: 3, fps: 30 })).toEqual([4, 5, 5]);
  });

  it('refuses a clip that starts before the first capture', () => {
    expect(() => retime(captured, { start: 9, frames: 3, fps: 30 })).toThrow(/before the first capture/);
  });

  it('refuses a capture with no frames', () => {
    expect(() => retime([], { start: 10, frames: 3, fps: 30 })).toThrow(/before the first capture/);
  });
});

describe('toClipBox', () => {
  it('turns a box in CSS pixels into whole clip pixels that still cover it', () => {
    expect(toClipBox({ x: 16.2, y: 400.5, width: 100.1, height: 20 }, 3)).toEqual({
      x: 48,
      y: 1201,
      width: 301,
      height: 61,
    });
  });
});

describe('formatMoney', () => {
  it.each([
    [270, '$270.00'],
    [1234.5, '$1,234.50'],
    [20.909999999999997, '$20.91'],
    [-0.001, '$0.00'],
    [-3, '-$3.00'],
  ])('writes %s as the app does: %s', (value, text) => {
    expect(formatMoney(value)).toBe(text);
  });
});

// Day D after the kopi, as the story has it.
const figures = { hero: 270, budget: 20.91, spent: 1.8, remaining: 19.11, streak: 4 };
const onScreen = {
  hero: '$270.00',
  today: '$1.80 of $20.91',
  remaining: '$19.11 left to spend today',
  count: '4',
};

describe('checkScreen', () => {
  it('says what the screen reads for the figures the app answered with', () => {
    expect(screenText(figures)).toEqual(onScreen);
  });

  it('passes a screen that matches', () => {
    expect(() => checkScreen('log-kopi', onScreen, figures)).not.toThrow();
  });

  it.each(['hero', 'today', 'remaining', 'count'])('fails the run when the %s differs, naming it', (name) => {
    expect(() => checkScreen('log-kopi', { ...onScreen, [name]: '$0.01' }, figures)).toThrow(
      new RegExp(`log-kopi: ${name} reads "\\$0\\.01"`)
    );
  });

  it('fails the run when a line is missing', () => {
    expect(() => checkScreen('home-d', { ...onScreen, count: undefined }, figures)).toThrow(/home-d: count/);
  });
});
