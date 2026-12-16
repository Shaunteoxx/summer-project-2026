const PAGE_SIZES = [3, 2]; // longer first, so it wins a tie

// What it costs to have a word that ends a sentence or a clause in the middle of a page.
const breakCost = (word) => (/[.!?…]$/.test(word) ? 100 : /[,:;]$/.test(word) ? 10 : 0);

// Splits the words into pages of 2–3, breaking at punctuation where it can and
// into as few pages as it can. A line of one word is one page.
function sizes(words) {
  const best = Array(words.length + 1);
  best[words.length] = { cost: 0, sizes: [] };
  for (let i = words.length - 1; i >= 0; i -= 1) {
    for (const size of PAGE_SIZES) {
      const rest = best[i + size];
      if (!rest) continue;
      const inside = words.slice(i, i + size - 1);
      const cost = rest.cost + 1 + inside.reduce((sum, word) => sum + breakCost(word), 0);
      if (!best[i] || cost < best[i].cost) best[i] = { cost, sizes: [size, ...rest.sizes] };
    }
  }
  return best[0]?.sizes ?? [words.length];
}

// The beat's words with the frames each one is spoken over.
function timedWords(beat, line, fps) {
  const texts = beat.caption.trim().split(/\s+/);
  const timed = line.words?.length === texts.length && line.words.every((w) => Number.isFinite(w.start) && Number.isFinite(w.end));
  if (!timed) throw new Error(`beat "${beat.id}" has no timing for each caption word: run npm run voice`);
  const frameAt = (seconds) => beat.voice.startFrame + Math.round(seconds * fps);
  return texts.map((text, i) => {
    const startFrame = frameAt(line.words[i].start);
    return { text, startFrame, endFrame: Math.max(startFrame + 1, frameAt(line.words[i].end)) };
  });
}

// A page stays up until the next one takes its place. A beat's last page stays to
// the cut, so it can still be read after the voice stops.
function pagesFor(beat, words) {
  let from = 0;
  const groups = sizes(words.map((w) => w.text)).map((size) => words.slice(from, (from += size)));
  return groups.map((group, i) => ({
    beatId: beat.id,
    startFrame: group[0].startFrame,
    endFrame: groups[i + 1]?.[0].startFrame ?? beat.endFrame,
    words: group,
    // The end card says its line as its title, so it has no page of its own; the
    // SRT keeps the line.
    onScreen: beat.shot !== 'end-card',
  }));
}

// With no voice there is no timing to follow, so there are no captions.
export function captions({ voice }, { fps, beats }) {
  if (!voice) return { captions: [] };
  return { captions: beats.flatMap((beat) => pagesFor(beat, timedWords(beat, voice.lines[beat.id], fps))) };
}
