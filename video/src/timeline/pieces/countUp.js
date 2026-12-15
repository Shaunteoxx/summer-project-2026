import { Easing, interpolate } from 'remotion';
import { formatMoney } from '../../../scripts/record/figures.js';

const BEFORE = 18;
const COUNT = 30;
const GAIN_AFTER = 6;
// How long the "+$" wants to be on screen. A shorter beat hurries the count.
const GAIN_HOLD = 21;

// Where the overlay draws its figures: above the captions and the Buddy, with
// room under them for its jump.
export const COUNT_UP_BOX = { left: 200, right: 880, top: 262, bottom: 740 };

// Whole cents of the figure as the app shows it.
const shownCents = (value) => Math.round(Number(formatMoney(value).replace(/[$,]/g, '')) * 100);

// D's daily budget counting up to D+1's, on the D+1 beat that holds the frame
// from before the app's own animation.
export function countUp({ shots: manifests }, { shots }) {
  const beat = shots.find((shot) => shot.segment === 'countUp');
  if (!beat) return { countUp: null };
  const { previous, figures } = manifests['home-d1'];
  const budgets = [previous?.budget, figures?.budget];
  if (!budgets.every(Number.isFinite)) {
    throw new Error('shot "home-d1" lacks the budget of D or of D+1 to count between');
  }
  const [fromText, toText] = budgets.map(formatMoney);
  const [fromCents, toCents] = budgets.map(shownCents);
  if (toCents <= fromCents) {
    throw new Error(`the daily budget does not rise from D (${fromText}) to D+1 (${toText})`);
  }
  const { beatId, startFrame, endFrame } = beat;
  const pace = Math.min(1, (endFrame - startFrame) / (BEFORE + COUNT + GAIN_AFTER + GAIN_HOLD));
  const countStartFrame = startFrame + Math.floor(BEFORE * pace);
  const countEndFrame = countStartFrame + Math.floor(COUNT * pace);
  return {
    countUp: {
      beatId,
      startFrame,
      endFrame,
      countStartFrame,
      countEndFrame,
      gainFrame: countEndFrame + Math.floor(GAIN_AFTER * pace),
      fromCents,
      toCents,
      fromText,
      toText,
      gainText: `+${formatMoney((toCents - fromCents) / 100)}`,
    },
  };
}

// The figure on a frame.
export const countAt = ({ countStartFrame, countEndFrame, fromCents, toCents }, frame) =>
  formatMoney(
    Math.round(
      interpolate(frame, [countStartFrame, countEndFrame], [fromCents, toCents], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.bezier(0.32, 0.72, 0, 1),
      })
    ) / 100
  );
