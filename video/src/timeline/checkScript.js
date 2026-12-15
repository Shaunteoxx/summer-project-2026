import { MUSIC_LEVELS } from './pieces/music.js';

// The voiceover never says an amount, so any digit outside an ordinal date and
// any money word is one.
const ORDINAL = /\b\d{1,2}(st|nd|rd|th)\b/gi;
const AMOUNT = /\d|\$|\b(dollars?|cents?|bucks?|sgd)\b/i;

// period-sheet, phone-plan, banners and friends aren't recorded or drawn yet:
// their beats show a placeholder card.
const SHOTS = ['hook', 'home-d', 'log-kopi', 'home-d1', 'period-sheet', 'phone-plan', 'banners', 'friends', 'end-card'];
// The moments of a recording a beat can name (scripts/record/segments.js).
const SEGMENTS = { 'home-d1': ['countUp', 'badge'] };
const BUDDY_ACTIONS = ['peek', 'hopOnto', 'catchAndToss', 'jump', 'stand', 'ringBell', 'wave', 'hopIntoIcon'];

const isBlank = (value) => typeof value !== 'string' || value.trim() === '';

const wordCount = (text) => text.trim().split(/\s+/).length;

export function checkScript(script) {
  if (!Array.isArray(script.beats) || script.beats.length === 0) throw new Error('the script has no beats');
  const level = script.musicLevel ?? null;
  if (level !== null && !MUSIC_LEVELS.includes(level)) {
    throw new Error(`the script's music level ${JSON.stringify(level)} is not one of ${MUSIC_LEVELS.join(', ')} or null`);
  }
  script.beats.forEach((beat, index) => {
    if (isBlank(beat.id)) throw new Error(`beat ${index + 1} has a blank id`);
    for (const field of ['spoken', 'caption', 'shot', 'buddy']) {
      if (isBlank(beat[field])) throw new Error(`beat "${beat.id}" has a blank ${field}`);
    }
    if (!SHOTS.includes(beat.shot)) {
      throw new Error(`beat "${beat.id}" names an unknown shot "${beat.shot}"`);
    }
    if (beat.segment !== undefined && !SEGMENTS[beat.shot]?.includes(beat.segment)) {
      throw new Error(`beat "${beat.id}" names an unknown segment "${beat.segment}" of shot "${beat.shot}"`);
    }
    if (!BUDDY_ACTIONS.includes(beat.buddy)) {
      throw new Error(`beat "${beat.id}" names an unknown Buddy action "${beat.buddy}"`);
    }
    if (AMOUNT.test(beat.spoken.replace(ORDINAL, ''))) {
      throw new Error(`beat "${beat.id}" says an amount: ${beat.spoken}`);
    }
    // Captions are timed by their spoken word, so a respelling keeps one for one.
    if (wordCount(beat.spoken) !== wordCount(beat.caption)) {
      throw new Error(`beat "${beat.id}" has ${wordCount(beat.spoken)} spoken words for ${wordCount(beat.caption)} caption words`);
    }
    if (!Number.isFinite(beat.maxSeconds) || beat.maxSeconds <= 0) {
      throw new Error(`beat "${beat.id}" has no maximum length in seconds`);
    }
  });
}
