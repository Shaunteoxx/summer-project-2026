// ADR 0015: the optional name Home greets you by. Keep in step with
// frontend/src/lib/displayName.js, which checks the same rules inline.

/**
 * Characters as a person counts them: an emoji with a skin tone, a family
 * emoji or a letter with an accent is one. Twenty is what fits Home's greeting
 * on a 320px phone in two lines at most, even in wide characters such as
 * Chinese or emoji ("Welcome back, " plus about 8 on the first line, the rest
 * on the second), and it matches the username's 20.
 */
export const DISPLAY_NAME_MAX = 20;

// One character may be several code units (👨🏽‍👩🏽‍👧🏽‍👦🏽 is 19). Past this it is a
// letter buried under stacked combining marks, which draws far outside its
// line, or a way to store a large string as "one character".
const MAX_UNITS_PER_CHARACTER = 32;

// ADR 0023. Characters that draw nothing: Unicode's default-ignorables (zero-
// width spaces and joiners, the word joiner, the byte-order mark, direction
// marks, variation selectors, Hangul fillers) and the braille blank. Fine
// inside a name (an emoji or a Persian word needs its joiners), but a name of
// only these and spaces would have Home greet nobody you can see.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\u2800]/u;
const NOTHING_VISIBLE = /^[\s\p{Default_Ignorable_Code_Point}\u2800]*$/u;
// A line break or control character (tab, NUL, ESC…) inside the name: the
// greeting is one line. Trimming has already taken any off the ends.
const CONTROL = /[\p{Cc}\u2028\u2029]/u;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Checks a display name that is already known to be text. Returns the value
 * to store ("" clears it) or an error message.
 */
export function parseDisplayName(raw) {
  const value = raw.trim();
  // Before segmenting, so a huge string costs nothing to refuse.
  if (value.length > DISPLAY_NAME_MAX * MAX_UNITS_PER_CHARACTER) {
    return { error: `Keep it to ${DISPLAY_NAME_MAX} characters or fewer.` };
  }
  // Only spaces clears the name; spaces and invisible characters is refused.
  // Tested on what was sent, since trim() also takes the byte-order mark.
  if (NOTHING_VISIBLE.test(raw) && INVISIBLE.test(raw)) {
    return { error: "Type a name you can see, or clear the field." };
  }
  if (CONTROL.test(value)) {
    return { error: "Keep it on one line, with no tabs or hidden characters." };
  }
  let count = 0;
  for (const { segment } of segmenter.segment(value)) {
    count += 1;
    if (count > DISPLAY_NAME_MAX || segment.length > MAX_UNITS_PER_CHARACTER) {
      return { error: `Keep it to ${DISPLAY_NAME_MAX} characters or fewer.` };
    }
  }
  return { value };
}
