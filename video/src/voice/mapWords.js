const SPEECH = /[\p{L}\p{N}]/u;

const split = (text) => text.trim().split(/\s+/);

// Groups Kokoro's tokens into spoken words, then gives each caption word the
// timing of the spoken word in its place, so a respelling never reaches the screen.
export function mapWords(beat, tokens) {
  const groups = [[]];
  for (const token of tokens) {
    groups.at(-1).push(token);
    if (token.whitespace) groups.push([]);
  }
  const words = groups.filter((group) => group.length > 0);
  const captions = split(beat.caption);
  if (words.length !== captions.length) {
    throw new Error(`beat "${beat.id}" was spoken as ${words.length} words for ${captions.length} caption words`);
  }
  return words.map((group, i) => {
    // Punctuation and pauses don't count toward when a word is being said.
    const timed = group.filter((t) => SPEECH.test(t.text) && Number.isFinite(t.start) && Number.isFinite(t.end));
    if (timed.length === 0) throw new Error(`beat "${beat.id}" has no timing for "${split(beat.spoken)[i]}"`);
    return { text: captions[i], start: timed[0].start, end: timed.at(-1).end };
  });
}
