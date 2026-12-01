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
});
