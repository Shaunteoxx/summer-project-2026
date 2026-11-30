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
  let count = 0;
  for (const { segment } of segmenter.segment(value)) {
    count += 1;
    if (count > DISPLAY_NAME_MAX || segment.length > MAX_UNITS_PER_CHARACTER) {
      return { error: `Keep it to ${DISPLAY_NAME_MAX} characters or fewer.` };
    }
  }
  return { value };
}
