// ADR 0015: the optional name Home and the welcome tour greet you by. Keep the
// rules in step with backend/lib/displayName.js, which is the one that counts.

/** Characters as a person counts them; see the backend for why 20. */
export const DISPLAY_NAME_MAX = 20;

const MAX_UNITS_PER_CHARACTER = 32;

const segmenter =
  typeof Intl !== "undefined" && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

// Without Intl.Segmenter (Firefox before 125), the same count closely enough
// for the names people type: a code point that only changes the one before it
// (an accent, a skin tone, a variation selector, a flag's tag characters, or
// anything after a zero-width joiner) doesn't start a character, and two
// regional indicators make one flag. Counting plain code points would call a
// family emoji seven characters and refuse names the server takes.
const EXTENDS_PREVIOUS =
  /^(?:\p{M}|‍|[︀-️]|[\u{1F3FB}-\u{1F3FF}]|[\u{E0020}-\u{E007F}])$/u;
const REGIONAL_INDICATOR = /[\u{1F1E6}-\u{1F1FF}]/u;

function approximateCharacters(text) {
  const characters = [];
  let afterJoiner = false;
  for (const codePoint of text) {
    const last = characters.length - 1;
    const completesFlag =
      REGIONAL_INDICATOR.test(codePoint) &&
      last >= 0 &&
      [...characters[last]].length === 1 &&
      REGIONAL_INDICATOR.test(characters[last]);
    if (last >= 0 && (afterJoiner || completesFlag || EXTENDS_PREVIOUS.test(codePoint))) {
      characters[last] += codePoint;
    } else {
      characters.push(codePoint);
    }
    afterJoiner = codePoint === "‍";
  }
  return characters;
}

/** `text` split into the characters a person would count. */
function charactersOf(text) {
  if (!segmenter) return approximateCharacters(text);
  return Array.from(segmenter.segment(text), ({ segment }) => segment);
}

/** How many characters a person would count in `text`. */
export function characterCount(text) {
  return charactersOf(text).length;
}

// ADR 0023, as on the server: characters that draw nothing (zero-width spaces
// and joiners, the word joiner, the byte-order mark, Hangul fillers, the
// braille blank…) are fine inside a name but can't be all of it, and a line
// break or control character can't be in it at all.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\u2800]/u;
const NOTHING_VISIBLE = /^[\s\p{Default_Ignorable_Code_Point}\u2800]*$/u;
const CONTROL = /[\p{Cc}\u2028\u2029]/u;

/** The inline error for a display name as typed, or "" when it can be saved. */
export function displayNameError(raw) {
  const value = raw.trim();
  // Before splitting, so a huge paste costs nothing to refuse.
  if (value.length > DISPLAY_NAME_MAX * MAX_UNITS_PER_CHARACTER) return tooLong();
  // On what was typed, since trim() also takes the byte-order mark.
  if (NOTHING_VISIBLE.test(raw) && INVISIBLE.test(raw)) {
    return "Type a name you can see, or clear the field.";
  }
  if (CONTROL.test(value)) return "Keep it on one line, with no tabs or hidden characters.";
  const characters = charactersOf(value);
  if (characters.length > DISPLAY_NAME_MAX) return tooLong();
  if (characters.some((character) => character.length > MAX_UNITS_PER_CHARACTER)) return tooLong();
  return "";
}

const tooLong = () => `Keep it to ${DISPLAY_NAME_MAX} characters or fewer.`;

/** The name to greet someone by: their display name, else their username. */
export function greetingName(person) {
  return person?.displayName?.trim() || person?.username || "";
}
