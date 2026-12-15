// The cover's words and where they go.
import { formatMoney } from '../../scripts/record/figures.js';

// What a 3:4 profile grid keeps of 1080×1920.
export const CENTRE_3_4 = { left: 0, right: 1080, top: 240, bottom: 1680 };

const across = { left: 108, width: 864 };
export const COVER_BOXES = {
  question: { ...across, top: 290, height: 300 },
  figure: { ...across, top: 620, height: 300 },
  label: { ...across, top: 930, height: 100 },
  // The Buddy stands under them, feet on the safe area's bottom edge. The figure
  // takes the whole width, so there is no room beside it.
  buddy: { left: 313, width: 454, top: 1060, height: 440 },
};

// The figure is Home's "left to spend today" on the D shot, so it is one the app
// calculated.
export function coverContent(shots) {
  const remaining = shots?.['home-d']?.figures?.remaining;
  if (!Number.isFinite(remaining)) throw new Error('no figure for the cover: run npm run record');
  // Green means money kept.
  if (!(remaining > 0)) throw new Error(`the cover needs money left today, not ${formatMoney(remaining)}`);
  return { question: 'how much can I spend today?', figure: formatMoney(remaining), label: 'left to spend today' };
}
