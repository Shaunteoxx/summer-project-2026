// One frame of the Buddy: the icon's wallet with dot eyes, a smile, stubby legs
// and noodle arms. `drawing` counts the drawings of the action it is doing.
import { ARMS, GESTURES, LIMB, REST_BOX, SHOE, TAB_INK, WAVE_LENGTH } from './art.js';
import { Bell } from './Bell.jsx';
import { STAGES } from './hop.js';
import { walkPose } from './walk.js';
import { Wallet, WalletDefs } from './Wallet.jsx';

const rad = (deg) => (deg * Math.PI) / 180;

// An arm from `from`, `len` long at `angle` degrees off straight down (positive
// is to the right), bent by `bend` at its middle, with a round hand.
const Arm = ({ from: [x, y], angle, length: len, bend, hand = 34 }) => {
  const ex = x + len * Math.sin(rad(angle));
  const ey = y + len * Math.cos(rad(angle));
  const mx = (x + ex) / 2 + bend * Math.cos(rad(angle));
  const my = (y + ey) / 2 - bend * Math.sin(rad(angle));
  return (
    <g>
      <path d={`M ${x} ${y} Q ${mx} ${my} ${ex} ${ey}`} stroke={LIMB} strokeWidth="26" strokeLinecap="round" fill="none" />
      <circle cx={ex} cy={ey} r={hand} fill={SHOE} />
    </g>
  );
};

const handOf = ({ from: [x, y], angle, length: len }) => [x + len * Math.sin(rad(angle)), y + len * Math.cos(rad(angle))];

const Leg = ({ x, angle }) => (
  <g transform={`rotate(${angle} ${x} 790)`}>
    {/* Starts up behind the body, so a talking bounce opens no gap. */}
    <rect x={x - 32} y="750" width="64" height="180" rx="32" fill={LIMB} />
    <ellipse cx={x + 18} cy="932" rx="56" ry="30" fill={SHOE} />
  </g>
);

const Eye = ({ cx, shut }) => (
  <g>
    <ellipse cx={cx} cy="592" rx="30" ry={shut ? 5 : 38} fill={TAB_INK} />
    {!shut && <circle cx={cx + 9} cy="579" r="10" fill="#FFF" />}
  </g>
);

// The inner ends raised.
const Worried = () => (
  <g stroke={TAB_INK} strokeWidth="14" strokeLinecap="round" fill="none">
    <path d="M 358 540 Q 392 530 424 510" />
    <path d="M 500 510 Q 532 530 566 540" />
  </g>
);

// Shut, it smiles, or turns down when worried; speaking, it opens as far as the
// voice is loud.
const Mouth = ({ open, worried }) => {
  const shut = worried ? 'M 428 696 Q 462 668 496 696' : 'M 424 672 Q 462 704 500 672';
  if (open < 0.12) return <path d={shut} stroke={TAB_INK} strokeWidth="14" strokeLinecap="round" fill="none" />;
  const depth = 24 + 76 * Math.min(open, 1);
  return (
    <>
      <path d={`M 418 668 Q 462 ${668 + 2 * depth} 506 668 Z`} fill={TAB_INK} stroke={TAB_INK} strokeWidth="10" strokeLinejoin="round" />
      {depth > 50 && <ellipse cx="462" cy={662 + depth * 0.82} rx="22" ry="10" fill="#4A4B52" />}
    </>
  );
};

// `air` is how far it is off the ground it casts its shadow on, in grid units;
// `stage` is the drawing of a hop (hop.js).
// `pull` is how far its limbs and face have pulled in, 0 to 1: at 1 it is the
// icon's wallet and nothing else.
export const Buddy = ({ drawing = 0, walking = false, mouth = 0, blink = false, lift: talkLift = 0, stage, gesture = 'rest', bell, wave, brows, air = 0, lean = 0, pull = 0 }) => {
  const { swing, bob, squash, fan, each, lift } = walkPose(walking ? drawing : null);
  const { stretch: [across, up], notes } = STAGES[stage] ?? { stretch: [1, 1], notes: 0 };
  const angles = GESTURES[gesture];
  const worried = brows === 'worried';
  // An arm holding the bell or waving doesn't swing with the stride.
  const arm = (side, stride) => {
    if (wave?.side === side) return { ...ARMS[side], angle: wave.angle, length: WAVE_LENGTH };
    return { ...ARMS[side], angle: angles[side] + (bell && side === 'right' ? 0 : stride) };
  };
  // Pulled in, an arm is a shorter one with a smaller hand.
  const drawn = (side, stride) => {
    const held = arm(side, stride);
    return { ...held, length: held.length * (1 - pull), hand: 34 * (1 - pull) };
  };
  const icon = pull >= 1;
  // The shadow shrinks and fades as it leaves the ground.
  const height = Math.min(air / 400, 1);
  return (
    <svg viewBox={`${REST_BOX.x} ${REST_BOX.y} ${REST_BOX.width} ${REST_BOX.height}`} width="100%" height="100%" style={{ overflow: 'visible', display: 'block' }}>
      <WalletDefs />
      {!icon && <ellipse cx="512" cy={946 + air} rx={250 * (1 - 0.4 * height)} ry="22" fill="#000" fillOpacity={(0.35 - 0.15 * height) * (1 - pull)} />}
      {/* A hop squashes and stretches the whole figure, and a lean tips it, about its feet. */}
      <g transform={`translate(504 968) rotate(${lean}) scale(${across} ${up}) translate(-504 -968)`}>
        <g transform={`translate(0 ${-bob})`}>
          {/* Pulled in, the legs tuck up behind the body. */}
          {!icon && (
            <g transform={`translate(0 790) scale(1 ${1 - pull}) translate(0 -790)`}>
              <Leg x={400} angle={swing} />
              <Leg x={630} angle={-swing} />
            </g>
          )}
          {/* Talking bounces the body; the feet and the shadow stay planted. */}
          <g transform={`translate(0 ${-talkLift})`}>
            <g transform={`translate(512 810) scale(${2 - squash} ${squash}) translate(-512 -810)`}>
              {!icon && <Arm {...drawn('left', -swing * 1.3)} />}
              {!icon && <Arm {...drawn('right', swing * 1.3)} />}
              {/* The icon lifts its wallet off the tile with a soft shadow. */}
              <g filter={pull > 0 ? 'url(#buddy-lift)' : undefined}>
                <Wallet fan={fan + notes} each={each} lift={lift} />
              </g>
              {!icon && (
                <g opacity={1 - pull}>
                  <Eye cx={398} shut={blink} />
                  <Eye cx={526} shut={blink} />
                  {worried && <Worried />}
                  <Mouth open={mouth} worried={worried} />
                </g>
              )}
              {bell && <Bell hand={handOf(arm('right', 0))} {...bell} />}
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
};
