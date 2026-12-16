// The banner's size, and whether a text fits it. The layer draws from the same
// numbers the timeline checks with.
export const BANNER = {
  left: 108,
  top: 300,
  width: 864,
  padding: 32,
  // Between one banner and the next.
  gap: 24,
  // The icon and the app's name, and the space under them.
  header: 56,
  headerSpace: 16,
  lineHeight: 1.3,
  maxLines: 2,
  title: { fontSize: 44, weight: 600 },
  text: { fontSize: 40, weight: 500 },
};

// Geist's advance widths for U+0020 to U+007E, in thousandths of the font size,
// measured in Chrome from the files in public/fonts/. Anything else counts as a
// full em, so an unknown character can only make a text look longer.
const ADVANCES = {
  500: [243,230,369,515,659,794,651,192,325,325,433,565,215,425,215,496,680,406,630,626,651,641,636,589,625,638,298,298,545,648,549,577,930,695,688,711,708,610,596,718,709,282,608,670,584,890,742,756,658,750,681,659,596,695,694,938,659,652,561,352,492,352,408,564,256,590,611,569,611,582,416,611,592,258,284,610,299,885,592,594,611,611,398,546,414,587,562,830,608,555,565,426,275,426,532],
  600: [236,243,378,552,669,817,680,195,336,336,429,559,227,423,227,510,689,428,642,640,665,656,648,592,646,651,304,304,541,636,545,586,945,719,696,720,714,616,600,727,713,291,617,688,586,903,745,765,665,759,689,669,614,699,717,965,689,674,579,368,506,368,414,565,261,605,624,586,624,596,432,623,601,270,308,629,313,893,601,608,624,624,412,562,431,597,586,840,630,571,581,429,285,429,527],
};

const widthOf = (text, { fontSize, weight }) =>
  [...text].reduce((sum, c) => sum + (ADVANCES[weight][c.charCodeAt(0) - 32] ?? 1000), 0) * (fontSize / 1000);

// Greedy wrapping by words, as the browser does it: how many lines the text
// takes. A word wider than the banner never fits.
function linesOf(text, style) {
  const room = BANNER.width - 2 * BANNER.padding;
  let lines = 1;
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    if (widthOf(word, style) > room) return Infinity;
    const longer = line ? `${line} ${word}` : word;
    if (widthOf(longer, style) <= room) line = longer;
    else [lines, line] = [lines + 1, word];
  }
  return lines;
}

export const fitsBanner = (text, style) => linesOf(text, style) <= BANNER.maxLines;

const heightOf = (text, style) => linesOf(text, style) * style.fontSize * BANNER.lineHeight;

// The canvas box of each banner once landed, one under the other.
export function bannerBoxes(banners) {
  let top = BANNER.top;
  return banners.map(({ title, body }) => {
    const height =
      2 * BANNER.padding + BANNER.header + BANNER.headerSpace + heightOf(title, BANNER.title) + heightOf(body, BANNER.text);
    const box = { left: BANNER.left, right: BANNER.left + BANNER.width, top, bottom: top + height };
    top = box.bottom + BANNER.gap;
    return box;
  });
}
