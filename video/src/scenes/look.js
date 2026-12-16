import { cancelRender, continueRender, delayRender, Easing, interpolate, staticFile } from 'remotion';

// The app's dark theme (frontend/src/index.css, .dark). `positive` is green for
// money kept, and only ever that, as in the app.
export const colour = {
  canvas: 'hsl(240 4% 9%)',
  surface: 'hsl(240 4% 12.5%)',
  surface2: 'hsl(240 4% 16.5%)',
  hairline: 'hsl(240 4% 19%)',
  hairlineStrong: 'hsl(240 4% 26%)',
  ink: 'hsl(60 4% 95%)',
  ink2: 'hsl(228 3% 70%)',
  ink3: 'hsl(230 3% 60%)',
  positive: 'hsl(157 60% 55%)',
};

export const FONT = 'Geist';

// The app's one ease-out.
export const easeOut = Easing.bezier(0.32, 0.72, 0, 1);

export const tween = (frame, [start, end], [from, to], easing = easeOut) =>
  interpolate(frame, [start, end], [from, to], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing });

// Bundled so a render needs no network. A frame must not be taken before the
// faces arrive, or it falls back to another font.
if (typeof document !== 'undefined') {
  const handle = delayRender('Loading Geist');
  Promise.all(
    [500, 600].map((weight) => {
      const url = staticFile(`fonts/geist-sans-latin-${weight}-normal.woff2`);
      const face = new FontFace(FONT, `url('${url}') format('woff2')`, { weight: String(weight) });
      document.fonts.add(face);
      return face.load();
    }),
  ).then(() => continueRender(handle), cancelRender);
}
