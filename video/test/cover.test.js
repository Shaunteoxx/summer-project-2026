import { describe, expect, it } from 'vitest';
import { COVER_BOXES, CENTRE_3_4, coverContent } from '../src/cover/cover.js';
import { SAFE } from '../src/timeline/camera.js';
import shots from './fixtures/shots.json';

const withRemaining = (remaining) => ({
  ...shots,
  'home-d': { ...shots['home-d'], figures: { ...shots['home-d'].figures, remaining } },
});

describe('the cover', () => {
  it("shows the D shot's left-to-spend figure, as the app writes it", () => {
    expect(coverContent(shots)).toEqual({
      question: 'how much can I spend today?',
      figure: '$20.91',
      label: 'left to spend today',
    });
  });

  it('follows the recording, not a typed figure', () => {
    expect(coverContent(withRemaining(7.5)).figure).toBe('$7.50');
  });

  it.each([
    ['nothing is recorded', null],
    ['the D shot is missing', { 'log-kopi': shots['log-kopi'] }],
    ['the figure is missing', withRemaining(undefined)],
    // Green means money kept.
    ['nothing is left', withRemaining(0)],
  ])('is refused when %s', (_, recorded) => {
    expect(() => coverContent(recorded)).toThrow(/cover/);
  });

  it("keeps its text inside the centre 3:4 and the video's safe area", () => {
    // 1080×1920 cropped to 3:4 about its centre.
    expect(CENTRE_3_4).toEqual({ left: 0, right: 1080, top: 240, bottom: 1680 });
    for (const box of Object.values(COVER_BOXES)) {
      for (const area of [CENTRE_3_4, SAFE]) {
        expect(box.left).toBeGreaterThanOrEqual(area.left);
        expect(box.left + box.width).toBeLessThanOrEqual(area.right);
        expect(box.top).toBeGreaterThanOrEqual(area.top);
        expect(box.top + box.height).toBeLessThanOrEqual(area.bottom);
      }
    }
  });

  it('puts the question over the figure, without overlap', () => {
    const { question, figure, label } = COVER_BOXES;
    expect(question.top + question.height).toBeLessThanOrEqual(figure.top);
    expect(figure.top + figure.height).toBeLessThanOrEqual(label.top);
  });

  it('stands the Buddy under the figure and the words, clear of them, in the same safe areas', () => {
    const { buddy, figure, label } = COVER_BOXES;
    expect(buddy.top).toBeGreaterThanOrEqual(label.top + label.height);
    // Its middle is close to the figure's, so it reads as standing by it.
    const middle = (box) => box.left + box.width / 2;
    expect(Math.abs(middle(buddy) - middle(figure))).toBeLessThanOrEqual(figure.width / 4);
    // The wallet's proportions: wider than tall, and big enough to read in a grid.
    expect(buddy.height).toBeGreaterThanOrEqual(400);
  });
});
