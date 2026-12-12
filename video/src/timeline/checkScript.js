// The voiceover never says an amount, so any digit outside an ordinal date and
// any money word is one.
const ORDINAL = /\b\d{1,2}(st|nd|rd|th)\b/gi;
const AMOUNT = /\d|\$|\b(dollars?|cents?|bucks?|sgd)\b/i;

const SHOTS = ['hook', 'home-d', 'log-kopi', 'home-d1', 'end-card'];

const isBlank = (value) => typeof value !== 'string' || value.trim() === '';

const fitsAWholeFrame = ({ minSeconds: min, maxSeconds: max }, fps) =>
  Number.isFinite(min) && Number.isFinite(max) && min > 0 && Math.ceil(min * fps) <= Math.floor(max * fps);

export function checkScript(script, fps) {
  if (!Array.isArray(script.beats) || script.beats.length === 0) throw new Error('the script has no beats');
  script.beats.forEach((beat, index) => {
    if (isBlank(beat.id)) throw new Error(`beat ${index + 1} has a blank id`);
    for (const field of ['spoken', 'caption', 'shot']) {
      if (isBlank(beat[field])) throw new Error(`beat "${beat.id}" has a blank ${field}`);
    }
    if (!SHOTS.includes(beat.shot)) {
      throw new Error(`beat "${beat.id}" names an unknown shot "${beat.shot}"`);
    }
    if (AMOUNT.test(beat.spoken.replace(ORDINAL, ''))) {
      throw new Error(`beat "${beat.id}" says an amount: ${beat.spoken}`);
    }
    if (!fitsAWholeFrame(beat, fps)) {
      throw new Error(`beat "${beat.id}" has no length between ${beat.minSeconds} and ${beat.maxSeconds} s`);
    }
  });
}
