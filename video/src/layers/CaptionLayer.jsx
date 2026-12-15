import { AbsoluteFill, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame } from 'remotion';
import { wordScale } from '../captions/emphasis.js';

// The band the captions own, in canvas pixels: under the hook and end-card text
// (which end above y 1130) and clear of TikTok's bottom text and right buttons.
export const CAPTION_BAND = { left: 108, top: 1180, width: 864, height: 260 };

// 600 is the heaviest weight the app uses. Its own family name, so it doesn't
// depend on another scene having loaded Geist first.
const FONT = 'Geist Captions';

if (typeof document !== 'undefined') {
  const handle = delayRender('Loading the caption font');
  const face = new FontFace(FONT, `url('${staticFile('fonts/geist-sans-latin-600-normal.woff2')}') format('woff2')`, {
    weight: '600',
  });
  document.fonts.add(face);
  face.load().then(() => continueRender(handle), cancelRender);
}

export const CaptionLayer = ({ timeline }) => {
  const frame = useCurrentFrame();
  const page = timeline.captions.find((p) => p.onScreen !== false && frame >= p.startFrame && frame < p.endFrame);
  if (!page) return null;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          ...CAPTION_BAND,
          display: 'flex',
          flexWrap: 'wrap',
          alignContent: 'center',
          justifyContent: 'center',
          // Wide enough that the bigger word doesn't touch its neighbours.
          columnGap: '0.56em',
          fontFamily: FONT,
          fontWeight: 600,
          fontSize: 80,
          lineHeight: 1.3,
          color: '#fff',
          // The dark stroke and shadow keep white readable over the app's screens.
          WebkitTextStroke: '10px #000',
          paintOrder: 'stroke fill',
          textShadow: '0 6px 24px rgb(0 0 0 / 0.6)',
        }}
      >
        {page.words.map((word) => (
          <span key={word.startFrame} style={{ display: 'inline-block', scale: String(wordScale(frame, word)) }}>
            {word.text}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};
