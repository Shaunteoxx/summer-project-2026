import { SHOE, TAB_INK } from './art.js';

// A hand bell held up over the hand at (x, y) on the icon's grid, tipped by
// `tilt` degrees about it. While it rings, sound lines come off both sides.
export const Bell = ({ hand: [x, y], tilt = 0, swing }) => (
  <g transform={`translate(${x} ${y})`}>
    <g transform={`rotate(${tilt})`}>
      <path d="M 0 0 L 0 -50" stroke={SHOE} strokeWidth="30" strokeLinecap="round" />
      <path d="M -108 -66 C -74 -92 -82 -234 0 -238 C 82 -234 74 -92 108 -66 Z" fill={SHOE} stroke={TAB_INK} strokeWidth="14" strokeLinejoin="round" />
      <circle cx="0" cy="-250" r="20" fill={SHOE} stroke={TAB_INK} strokeWidth="12" />
      <path d="M -80 -108 L 80 -108" stroke={TAB_INK} strokeWidth="12" strokeLinecap="round" />
    </g>
    {swing != null && swing < 4 && (
      <g stroke={SHOE} strokeWidth="18" strokeLinecap="round" fill="none">
        <path d="M -150 -210 Q -178 -160 -150 -110" />
        <path d="M 150 -210 Q 178 -160 150 -110" />
      </g>
    )}
  </g>
);
