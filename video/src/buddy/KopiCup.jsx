// A kopitiam cup of kopi on its saucer, drawn in code. It carries no words and
// no figures.
export const KopiCup = () => (
  <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ overflow: 'visible', display: 'block' }}>
    <path d="M 38 8 q 8 8 0 16 M 56 8 q 8 8 0 16" stroke="#FFF" strokeOpacity="0.55" strokeWidth="5" strokeLinecap="round" fill="none" />
    <ellipse cx="50" cy="84" rx="48" ry="12" fill="#D3D3CE" />
    <path d="M 74 46 q 22 0 18 14 q -3 11 -23 10" stroke="#F4F4F1" strokeWidth="8" strokeLinecap="round" fill="none" />
    <path d="M 20 34 H 78 L 72 74 Q 70 84 58 84 H 40 Q 28 84 26 74 Z" fill="#FFF" />
    <rect x="23" y="56" width="52" height="7" fill="#2BB985" />
    <ellipse cx="49" cy="34" rx="29" ry="8" fill="#FFF" />
    <ellipse cx="49" cy="35" rx="24" ry="5.5" fill="#6B4226" />
  </svg>
);
