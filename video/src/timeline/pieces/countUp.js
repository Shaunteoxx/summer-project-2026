import { Easing, interpolate } from 'remotion';
import { formatMoney } from '../../../scripts/record/figures.js';

const BEFORE = 18;
const COUNT = 30;
const GAIN_AFTER = 6;

// Whole cents of the figure as the app shows it.
const shownCents = (value) => Math.round(Number(formatMoney(value).replace(/[$,]/g, '')) * 100);

// D's daily budget counting up to D+1's, on the D+1 beat that holds the frame
// from before the app's own animation.
export function countUp({ shots: manifests }, { shots }) {
  const beat = shots.find((shot) => shot.shot === 'home-d1' && shot.to === 1);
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
  const countStartFrame = startFrame + BEFORE;
  const countEndFrame = countStartFrame + COUNT;
  return {
    countUp: {
      beatId,
      startFrame,
      endFrame,
      countStartFrame,
      countEndFrame,
      gainFrame: countEndFrame + GAIN_AFTER,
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
