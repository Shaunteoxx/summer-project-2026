// ADR 0015: the optional name Home and the welcome tour greet you by. Keep the
// rules in step with backend/lib/displayName.js, which is the one that counts.

/** Characters as a person counts them; see the backend for why 20. */
export const DISPLAY_NAME_MAX = 20;

const MAX_UNITS_PER_CHARACTER = 32;

const segmenter =
  typeof Intl !== "undefined" && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** How many characters a person would count in `text`. */
export function characterCount(text) {
  if (!segmenter) return [...text].length;
  let count = 0;
  for (const _ of segmenter.segment(text)) count += 1; // eslint-disable-line no-unused-vars
  return count;
}

/** The inline error for a display name as typed, or "" when it can be saved. */
export function displayNameError(raw) {
  const value = raw.trim();
  if (value.length > DISPLAY_NAME_MAX * MAX_UNITS_PER_CHARACTER) return tooLong();
  if (characterCount(value) > DISPLAY_NAME_MAX) return tooLong();
  if (segmenter) {
    for (const { segment } of segmenter.segment(value)) {
      if (segment.length > MAX_UNITS_PER_CHARACTER) return tooLong();
    }
  }
  return "";
}

const tooLong = () => `Keep it to ${DISPLAY_NAME_MAX} characters or fewer.`;

/** The name to greet someone by: their display name, else their username. */
export function greetingName(person) {
  return person?.displayName?.trim() || person?.username || "";
}
