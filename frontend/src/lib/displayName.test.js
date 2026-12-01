/**
 * The display name's inline check (ADR 0015) counts characters as a person
 * does: an emoji with a skin tone, a family emoji, a flag or an accented
 * letter is one. The server counts with Intl.Segmenter; browsers without it
 * (Firefox before 125) must not refuse a name the server would take.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const SAMPLES = [
  ["Ana", 3],
  ["陈小明", 3],
  ["👨‍👩‍👧‍👦", 1], // family: four people joined by zero-width joiners
  ["👍🏽", 1], // thumbs up with a skin tone
  ["é", 1], // e + combining acute accent
  ["🇸🇬", 1], // flag: two regional indicators
  ["🇸🇬🇲🇾", 2],
  ["❤️", 1], // heart + variation selector
  ["🏴󠁧󠁢󠁳󠁣󠁴󠁿", 1], // Scotland: black flag + tag characters
  ["Zoë 🙂", 5],
];

async function load({ segmenter }) {
  vi.resetModules();
  if (!segmenter) {
    vi.stubGlobal("Intl", Object.create(Intl, { Segmenter: { value: undefined } }));
  }
  return import("./displayName.js");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each([
  ["with Intl.Segmenter", { segmenter: true }],
  ["without Intl.Segmenter", { segmenter: false }],
])("display name %s", (_, options) => {
  it.each(SAMPLES)("counts %s as %i", async (text, expected) => {
    const { characterCount } = await load(options);
    expect(characterCount(text)).toBe(expected);
  });

  it("accepts twenty family emoji", async () => {
    const { displayNameError } = await load(options);
    expect(displayNameError("👨‍👩‍👧‍👦".repeat(20))).toBe("");
  });

  it("refuses a twenty-first character", async () => {
    const { displayNameError } = await load(options);
    expect(displayNameError("a".repeat(21))).toBe("Keep it to 20 characters or fewer.");
    expect(displayNameError("👍🏽".repeat(21))).toBe("Keep it to 20 characters or fewer.");
  });

  it("refuses one character buried under 40 combining marks", async () => {
    const { displayNameError } = await load(options);
    expect(displayNameError(`a${"́".repeat(40)}`)).toBe("Keep it to 20 characters or fewer.");
  });

  // ADR 0023: Home must greet someone you can see, on one line.
  it.each([
    ["a zero-width space", "\u200B"],
    ["joiners", "\u200C\u200D"],
    ["a word joiner", "\u2060"],
    ["a byte-order mark", "\uFEFF"],
    ["zero-width spaces between spaces", " \u200B\u200B "],
    ["a Hangul filler", "\u3164"],
    ["a braille blank", "\u2800"],
  ])("refuses a name of only %s", async (_, name) => {
    const { displayNameError } = await load(options);
    expect(displayNameError(name)).toBe("Type a name you can see, or clear the field.");
  });

  it.each([
    ["a line break", "Mei\nLing"],
    ["a line separator", "Mei\u2028Ling"],
    ["a tab", "Mei\tLing"],
    ["NUL", "Mei\u0000"],
    ["ESC", "Mei\u001BLing"],
    ["DEL", "Mei\u007F"],
  ])("refuses %s inside a name", async (_, name) => {
    const { displayNameError } = await load(options);
    expect(displayNameError(name)).toBe("Keep it on one line, with no tabs or hidden characters.");
  });

  it("still lets line breaks and tabs around a name be trimmed off", async () => {
    const { displayNameError } = await load(options);
    expect(displayNameError("\t Mei Ling \n")).toBe("");
  });

  it("keeps the joiners an emoji or a script needs inside a name", async () => {
    const { displayNameError } = await load(options);
    for (const name of ["\u{1F469}\u{1F3FD}\u200D\u{1F4BB} Mei", "\u{1F3F3}\uFE0F\u200D\u{1F308}", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"]) {
      expect(displayNameError(name), name).toBe("");
    }
  });
});
