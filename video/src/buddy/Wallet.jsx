import { BODY, GREEN, GREEN_PALE, NOTE, NOTES, SNAP, TAB, TAB_INK, WHITE } from './art.js';

const box = ({ x, y, w, h, r }) => ({ x, y, width: w, height: h, rx: r });

// The white and the green, lit from the top across the whole grid as on the icon.
export const WalletDefs = () => (
  <defs>
    {[
      ['white', WHITE],
      ['green', GREEN],
    ].map(([name, [top, bottom]]) => (
      <linearGradient key={name} id={`buddy-${name}`} x1="0" y1="200" x2="0" y2="824" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor={top} />
        <stop offset="1" stopColor={bottom} />
      </linearGradient>
    ))}
    {/* The icon's own lift (frontend/scripts/icon-art.mjs), from the tile's units into the wallet's. */}
    <filter id="buddy-lift" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy={14 / 0.94} stdDeviation={20 / 0.94} floodColor="#000" floodOpacity="0.38" />
    </filter>
    <filter id="buddy-soften" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="12" />
    </filter>
  </defs>
);

const rect = ({ cx, cy }) => ({ x: cx - NOTE.w / 2, y: cy - NOTE.h / 2, width: NOTE.w, height: NOTE.h, rx: NOTE.r });

// A note's own turn: the icon's, plus how far it has flapped.
const turn = ({ cx, cy, rot }, flap) => [flap, `rotate(${rot} ${cx} ${cy})`].filter(Boolean).join(' ');

const Note = ({ note, flap }) => {
  const { x, y } = rect(note);
  return (
    <g transform={turn(note, flap)}>
      <rect {...rect(note)} fill={note.pale ? GREEN_PALE : 'url(#buddy-green)'} />
      <rect x={x + 26} y={y + 26} width={NOTE.w - 52} height={NOTE.h - 52} rx="16" fill="none" stroke="#FFF" strokeOpacity={0.38} strokeWidth="10" />
      <circle cx={note.cx} cy={note.cy} r={NOTE.h * 0.2} fill="#FFF" fillOpacity={0.38} />
    </g>
  );
};

// `fan` turns both notes, `each` turns each on its own on top of that, and
// `lift` raises them out of the pocket. All nought at rest.
export const Wallet = ({ fan = 0, each = [0, 0], lift = 0 }) => {
  const flaps = each.map((angle) =>
    [lift && `translate(0 ${-lift})`, fan && `rotate(${fan} 512 430)`, angle && `rotate(${angle} 512 440)`].filter(Boolean).join(' '),
  );
  return (
    <>
      {NOTES.map((note, i) => (
        <Note key={note.cx} note={note} flap={flaps[i]} />
      ))}
      {/* The notes are shaded just above the pocket, so they sit inside it. */}
      <clipPath id="buddy-notes">
        {NOTES.map((note, i) => (
          <rect key={note.cx} {...rect(note)} transform={turn(note, flaps[i])} />
        ))}
      </clipPath>
      <g clipPath="url(#buddy-notes)">
        <rect x={BODY.x - 40} y={BODY.y - 34} width={BODY.w + 80} height="64" fill="#000" fillOpacity={0.16} filter="url(#buddy-soften)" />
      </g>
      <rect {...box(BODY)} fill="url(#buddy-white)" />
      <rect {...box(TAB)} fill={TAB_INK} />
      <circle cx={SNAP.cx} cy={SNAP.cy} r={SNAP.r} fill="url(#buddy-green)" />
    </>
  );
};
