// Black-box tests for the UI review's pure helpers and the local-day hook.
//
// Written from .scratch/blackbox/ui-review/contract.md (R2–R4, R11, R33), ADR
// 0015 and tickets 12 and 14, not from the implementations. Where the docs are
// silent the expectation is a guess, marked `// GUESS:` on the line above.
import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

import * as client from "@/lib/displayName";
import { dateLabel } from "@/lib/entryDraft";
import { formatMonthName } from "@/lib/period";
import { useLocalToday } from "@/hooks/useLocalToday";
// The server's copy of the display-name rules. The client mirrors it, and the
// two must never disagree about what can be saved (R11).
import * as server from "../../../backend/lib/displayName.js";

// ───────────────────────────── shared fixtures ─────────────────────────────

const USERNAME = "kopi_lover_88";

const THUMB = "👍🏽"; // emoji with a skin tone
const FAMILY = "👨‍👩‍👧‍👦"; // family emoji, 11 code units
const E_ACUTE = "é"; // a letter with a combining accent
const FLAG = "🇸🇬"; // regional-indicator pair
const KEYCAP = "1️⃣"; // digit, variation selector, combining keycap
const RAINBOW_FLAG = "🏳️‍🌈"; // ZWJ sequence
const TECHNOLOGIST = "👩🏽‍💻"; // ZWJ sequence with a skin tone
const CJK_EXT_B = "𠀋"; // one CJK character outside the BMP (a surrogate pair)

// One character (one grapheme cluster) of exactly n code units: a letter with
// n − 1 combining accents stacked on it.
const oneCharOf = (n) => "e" + "́".repeat(n - 1);
// Three families joined by ZWJ: still one cluster, 35 code units.
const FAMILY_CHAIN = [FAMILY, FAMILY, FAMILY].join("‍");

// Every input the client and server are checked against side by side.
const SAMPLES = [
  ["empty", ""],
  ["one space", " "],
  ["only spaces", "     "],
  ["tab and newline", "\t\n"],
  ["plain name", "Shaun"],
  ["name with a space inside", "Shaun Teo"],
  ["surrounding spaces", "  Shaun  "],
  ["a username-like handle", USERNAME],
  ["20 letters", "a".repeat(20)],
  ["21 letters", "a".repeat(21)],
  ["20 letters inside spaces", "  " + "a".repeat(20) + "  "],
  ["21 letters inside spaces", "  " + "a".repeat(21) + "  "],
  ["20 letters, last accented", "a".repeat(19) + E_ACUTE],
  ["20 skin-tone emoji", THUMB.repeat(20)],
  ["21 skin-tone emoji", THUMB.repeat(21)],
  ["20 family emoji", FAMILY.repeat(20)],
  ["21 family emoji", FAMILY.repeat(21)],
  ["20 accented letters", E_ACUTE.repeat(20)],
  ["21 accented letters", E_ACUTE.repeat(21)],
  ["20 flags", FLAG.repeat(20)],
  ["21 flags", FLAG.repeat(21)],
  ["20 keycaps", KEYCAP.repeat(20)],
  ["21 keycaps", KEYCAP.repeat(21)],
  ["20 rainbow flags", RAINBOW_FLAG.repeat(20)],
  ["21 rainbow flags", RAINBOW_FLAG.repeat(21)],
  ["20 technologists", TECHNOLOGIST.repeat(20)],
  ["21 technologists", TECHNOLOGIST.repeat(21)],
  ["a panda and a name", "🐼 Panda"],
  ["Chinese name", "陳大文"],
  ["20 CJK", "你".repeat(20)],
  ["21 CJK", "你".repeat(21)],
  ["20 CJK outside the BMP", CJK_EXT_B.repeat(20)],
  ["21 CJK outside the BMP", CJK_EXT_B.repeat(21)],
  ["Korean", "김민준"],
  ["Arabic (RTL)", "مرحبا"],
  ["20 Arabic letters", "مرحبا".repeat(4)],
  ["21 Arabic letters", "مرحبا".repeat(4) + "ا"],
  ["Hebrew with a space (RTL)", "שלום עליכם"],
  ["Vietnamese accents", "Ngọc Ánh"],
  ["combining-accent name", "Zoë"],
  ["one character of 32 code units", oneCharOf(32)],
  ["one character of 33 code units", oneCharOf(33)],
  ["a ZWJ chain of 35 code units", FAMILY_CHAIN],
  ["no-break spaces around", " Shaun "],
  ["ideographic spaces around", "　陳大文　"],
  ["only a zero-width space", "​"],
  ["name with a newline inside", "Shaun\nTeo"],
  ["CRLF only", "\r\n"],
  ["only a byte-order mark", "\uFEFF"],
  ["only a word joiner", "\u2060"],
  ["zero-width spaces between spaces", " \u200B\u200B "],
  ["only a Hangul filler", "\u3164"],
  ["only a braille blank", "\u2800"],
  ["name with a tab inside", "Shaun\tTeo"],
  ["name with a line separator inside", "Shaun\u2028Teo"],
  ["name with NUL inside", "Shaun\u0000"],
  ["name with ESC inside", "Shaun\u001BTeo"],
  ["Persian word with a zero-width non-joiner", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"],
  ["lone surrogate", "\uD83D"],
  ["markup", "<b>Shaun</b>"],
  ["huge paste of letters", "a".repeat(100_000)],
  ["huge paste of families", FAMILY.repeat(10_000)],
];

// ───────────────────────────── timezone and visibility helpers ─────────────────────────────

const DEVICE_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Node re-reads TZ whenever it is assigned, so this moves the "device" to
// another timezone for Date's local getters and Intl's default zone.
function setZone(tz) {
  process.env.TZ = tz;
}

function inZone(tz, fn) {
  setZone(tz);
  try {
    return fn();
  } finally {
    setZone(DEVICE_ZONE);
  }
}

function setVisibility(state) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  Object.defineProperty(document, "hidden", { configurable: true, get: () => state === "hidden" });
}

function restoreVisibility() {
  delete document.visibilityState;
  delete document.hidden;
}

function switchApp(state) {
  setVisibility(state);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
}

// Runs the fake clock (and every timer due on the way) up to a UTC instant.
function advanceTo(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  restoreVisibility();
  setZone(DEVICE_ZONE);
});

// ───────────────────────────── display name: counting (R4) ─────────────────────────────

describe("display name: counting characters the way a person does (R4)", () => {
  it("caps names at 20 characters, on both sides", () => {
    expect(client.DISPLAY_NAME_MAX).toBe(20);
    expect(server.DISPLAY_NAME_MAX).toBe(20);
  });

  it("counts plain letters one each, and nothing as zero", () => {
    expect(client.characterCount("")).toBe(0);
    expect(client.characterCount("Shaun")).toBe(5);
    expect(client.characterCount(USERNAME)).toBe(13);
  });

  it("counts an emoji with a skin tone as one character", () => {
    expect(client.characterCount(THUMB)).toBe(1);
    expect(client.characterCount(THUMB.repeat(3))).toBe(3);
  });

  it("counts a family emoji as one character", () => {
    expect(client.characterCount(FAMILY)).toBe(1);
    expect(client.characterCount(FAMILY + FAMILY)).toBe(2);
  });

  it("counts a letter with an accent as one character, typed either way", () => {
    expect(client.characterCount("é")).toBe(1);
    expect(client.characterCount(E_ACUTE)).toBe(1);
    expect(client.characterCount("Zoë")).toBe(3);
    expect(client.characterCount("Ngọc Ánh")).toBe(8);
  });

  it("counts a flag as one character, and two flags as two", () => {
    expect(client.characterCount(FLAG)).toBe(1);
    expect(client.characterCount(FLAG + "🇲🇾")).toBe(2);
  });

  it("counts a keycap emoji as one character", () => {
    expect(client.characterCount(KEYCAP)).toBe(1);
    expect(client.characterCount("#️⃣")).toBe(1);
  });

  it("counts a ZWJ sequence as one character", () => {
    expect(client.characterCount(RAINBOW_FLAG)).toBe(1);
    expect(client.characterCount(TECHNOLOGIST)).toBe(1);
    expect(client.characterCount(FAMILY_CHAIN)).toBe(1);
  });

  it("counts Chinese, Korean and characters outside the BMP one each", () => {
    expect(client.characterCount("陳大文")).toBe(3);
    expect(client.characterCount("김민준")).toBe(3);
    expect(client.characterCount(CJK_EXT_B)).toBe(1);
    expect(client.characterCount(CJK_EXT_B.repeat(4))).toBe(4);
  });

  it("counts right-to-left text one letter each", () => {
    expect(client.characterCount("مرحبا")).toBe(5);
    expect(client.characterCount("שלום")).toBe(4);
  });

  it("counts a single character of 33 code units as one character", () => {
    expect(oneCharOf(33)).toHaveLength(33);
    expect(client.characterCount(oneCharOf(33))).toBe(1);
  });

  // GUESS: a person counts spaces as characters, and the count is of the text
  // as given (trimming is displayNameError's job, not the counter's).
  it("counts spaces as characters", () => {
    expect(client.characterCount("Shaun Teo")).toBe(9);
    expect(client.characterCount("  ab  ")).toBe(6);
  });

  it("counts a huge paste without falling over", () => {
    expect(client.characterCount("a".repeat(100_000))).toBe(100_000);
    expect(client.characterCount(THUMB.repeat(10_000))).toBe(10_000);
  });
});

// ───────────────────────────── display name: the inline error (R3, R4) ─────────────────────────────

describe("display name: what Edit Profile lets you save (R3, R4)", () => {
  it("lets you save a blank name, which clears it", () => {
    expect(client.displayNameError("")).toBe("");
  });

  it("lets you save only spaces, which clears it", () => {
    expect(client.displayNameError("   ")).toBe("");
    expect(client.displayNameError("\t\n ")).toBe("");
  });

  it("lets you save a name in any script, with emoji", () => {
    for (const name of ["Shaun", "Shaun Teo", "🐼 Panda", "陳大文", "김민준", "مرحبا", "שלום עליכם", "Ngọc Ánh", THUMB, FAMILY, FLAG, KEYCAP, RAINBOW_FLAG]) {
      expect(client.displayNameError(name), name).toBe("");
    }
  });

  it("lets you save exactly 20 characters", () => {
    expect(client.displayNameError("a".repeat(20))).toBe("");
    expect(client.displayNameError(THUMB.repeat(20))).toBe("");
    expect(client.displayNameError(FAMILY.repeat(20))).toBe("");
    expect(client.displayNameError(E_ACUTE.repeat(20))).toBe("");
    expect(client.displayNameError(FLAG.repeat(20))).toBe("");
    expect(client.displayNameError("你".repeat(20))).toBe("");
  });

  it("refuses 21 characters with a message", () => {
    for (const [label, name] of [
      ["letters", "a".repeat(21)],
      ["skin-tone emoji", THUMB.repeat(21)],
      ["families", FAMILY.repeat(21)],
      ["accented letters", E_ACUTE.repeat(21)],
      ["flags", FLAG.repeat(21)],
      ["CJK", "你".repeat(21)],
    ]) {
      const error = client.displayNameError(name);
      expect(typeof error, label).toBe("string");
      expect(error.length, label).toBeGreaterThan(0);
    }
  });

  // GUESS: the cap applies to the trimmed name (R3 "It is trimmed, and capped"),
  // so spaces around a 20-character name don't push it over.
  it("doesn't count the spaces around a name against the cap", () => {
    expect(client.displayNameError("  " + "a".repeat(20) + "  ")).toBe("");
    expect(client.displayNameError("  " + "a".repeat(21) + "  ")).not.toBe("");
  });

  it("lets you save a single character of exactly 32 code units", () => {
    expect(oneCharOf(32)).toHaveLength(32);
    expect(client.displayNameError(oneCharOf(32))).toBe("");
  });

  it("refuses a single character of 33 code units", () => {
    expect(client.displayNameError(oneCharOf(33))).not.toBe("");
    expect(client.displayNameError("Shaun " + oneCharOf(33))).not.toBe("");
    expect(client.displayNameError(FAMILY_CHAIN)).not.toBe("");
  });

  it("refuses a huge paste", () => {
    expect(client.displayNameError("a".repeat(100_000))).not.toBe("");
    expect(client.displayNameError(FAMILY.repeat(10_000))).not.toBe("");
  });

  // GUESS: an over-length error tells you the limit, so you know how far to cut.
  it("names the 20-character limit when a name is too long", () => {
    expect(client.displayNameError("a".repeat(21))).toMatch(/20/);
  });

  // GUESS: errors are sentences, so sentence case (R48): a capital first letter.
  it("writes its errors in sentence case", () => {
    for (const name of ["a".repeat(21), oneCharOf(33)]) {
      const error = client.displayNameError(name);
      expect(error, name.slice(0, 5)).not.toBe("");
      expect(error[0], name.slice(0, 5)).toBe(error[0].toUpperCase());
    }
  });
});

// ───────────────────────────── display name: the greeting (R2) ─────────────────────────────

describe("display name: who the greeting names (R2)", () => {
  it("greets you by your display name", () => {
    expect(client.greetingName({ username: USERNAME, displayName: "Shaun" })).toBe("Shaun");
  });

  it("greets you by a display name in any script or with emoji", () => {
    for (const name of ["🐼 Panda", "陳大文", "مرحبا", "שלום עליכם", FAMILY, `${THUMB} Sam`]) {
      expect(client.greetingName({ username: USERNAME, displayName: name }), name).toBe(name);
    }
  });

  it("greets you by your username when the display name is blank", () => {
    expect(client.greetingName({ username: USERNAME, displayName: "" })).toBe(USERNAME);
  });

  it("greets you by your username when you never set a display name", () => {
    expect(client.greetingName({ username: USERNAME })).toBe(USERNAME);
    expect(client.greetingName({ username: USERNAME, displayName: null })).toBe(USERNAME);
    expect(client.greetingName({ username: USERNAME, displayName: undefined })).toBe(USERNAME);
  });

  // GUESS: only spaces counts as blank (R3 "Blank (or only spaces) clears it"),
  // so the greeting falls back rather than greeting nobody.
  it("greets you by your username when the display name is only spaces", () => {
    expect(client.greetingName({ username: USERNAME, displayName: "   " })).toBe(USERNAME);
  });

  // GUESS: the greeting shows the name trimmed, the way the server stores it.
  it("greets you without the spaces around your display name", () => {
    expect(client.greetingName({ username: USERNAME, displayName: "  Shaun  " })).toBe("Shaun");
  });

  it("greets you by your display name when the username is missing", () => {
    expect(client.greetingName({ displayName: "Shaun" })).toBe("Shaun");
  });

  // GUESS: a person not loaded yet greets nobody, but never prints "null",
  // "undefined" or throws.
  it("never prints 'null' or 'undefined' for a person who isn't loaded", () => {
    for (const person of [null, undefined, {}]) {
      let name;
      expect(() => {
        name = client.greetingName(person);
      }, String(person)).not.toThrow();
      expect(typeof name, String(person)).toBe("string");
      expect(name, String(person)).not.toMatch(/undefined|null|object/i);
    }
  });

  // Not tested: a display name that isn't text. ADR 0015 (R3): "Anything that
  // isn't text is refused with 400", and /me and /home return what was stored
  // (R5), so no response carries one for the greeting to meet.
});

// ───────────────────────────── display name: client and server agree (R11) ─────────────────────────────

function serverAccepts(raw) {
  const result = server.parseDisplayName(raw);
  return !(result && result.error);
}

describe("display name: Edit Profile and the server agree (R11)", () => {
  it("allows on the phone exactly what the server will save", () => {
    const disagreements = [];
    for (const [label, raw] of SAMPLES) {
      const clientOk = client.displayNameError(raw) === "";
      const serverOk = serverAccepts(raw);
      if (clientOk !== serverOk) disagreements.push(`${label}: client ${clientOk ? "allows" : "refuses"}, server ${serverOk ? "allows" : "refuses"}`);
    }
    expect(disagreements).toEqual([]);
  });

  it("server answers with a value to store or an error message", () => {
    for (const [label, raw] of SAMPLES) {
      const result = server.parseDisplayName(raw);
      if (result.error) {
        expect(typeof result.error, label).toBe("string");
        expect(result.error.length, label).toBeGreaterThan(0);
      } else {
        expect(typeof result.value, label).toBe("string");
      }
    }
  });

  it("server stores the name trimmed, and blank or only spaces as cleared", () => {
    for (const [label, raw] of SAMPLES) {
      const result = server.parseDisplayName(raw);
      if (result.error) continue;
      expect(result.value, label).toBe(raw.trim());
    }
    expect(server.parseDisplayName("").value).toBe("");
    expect(server.parseDisplayName("     ").value).toBe("");
    expect(server.parseDisplayName("  Shaun  ").value).toBe("Shaun");
  });

  it("greets you by exactly the name the server stored", () => {
    for (const [label, raw] of SAMPLES) {
      const result = server.parseDisplayName(raw);
      if (result.error) continue;
      expect(client.greetingName({ username: USERNAME, displayName: result.value }), label).toBe(result.value || USERNAME);
    }
  });

  // GUESS: a greeting built straight from the typed name (as a preview would)
  // matches what the server will store and then greet by.
  it("greets you from the typed name the same way it will after saving", () => {
    for (const [label, raw] of SAMPLES) {
      const result = server.parseDisplayName(raw);
      if (result.error) continue;
      expect(client.greetingName({ username: USERNAME, displayName: raw }), label).toBe(result.value || USERNAME);
    }
  });
});

describe("display name: phones without Intl.Segmenter (R4, R11)", () => {
  // The ADR's "one character" samples, plus plain text any fallback must get right.
  const ADR_ONE_CHAR = [
    ["skin-tone emoji", THUMB],
    ["family emoji", FAMILY],
    ["accented letter (combining)", E_ACUTE],
    ["accented letter (precomposed)", "é"],
  ];
  const FALLBACK_SAMPLES = [
    ["empty", ""],
    ["only spaces", "   "],
    ["plain name", "Shaun"],
    ["surrounding spaces", "  Shaun  "],
    ["Chinese name", "陳大文"],
    ["only a zero-width space", "\u200B"],
    ["name with a tab inside", "Shaun\tTeo"],
    ["20 letters", "a".repeat(20)],
    ["21 letters", "a".repeat(21)],
    ["20 CJK", "你".repeat(20)],
    ["21 CJK", "你".repeat(21)],
    ...ADR_ONE_CHAR.flatMap(([label, ch]) => [
      [`20 × ${label}`, ch.repeat(20)],
      [`21 × ${label}`, ch.repeat(21)],
      [`19 letters + ${label}`, "a".repeat(19) + ch],
      [`20 letters + ${label}`, "a".repeat(20) + ch],
    ]),
  ];

  function withoutSegmenter() {
    const intl = {};
    for (const key of Object.getOwnPropertyNames(Intl)) {
      if (key !== "Segmenter") intl[key] = Intl[key];
    }
    vi.stubGlobal("Intl", intl);
  }

  async function freshClient() {
    vi.resetModules();
    return import("./displayName.js");
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("still counts a skin-tone emoji, a family emoji and an accented letter as one character", async () => {
    withoutSegmenter();
    expect(Intl.Segmenter).toBeUndefined();
    const fallback = await freshClient();
    for (const [label, ch] of ADR_ONE_CHAR) {
      expect(fallback.characterCount(ch), label).toBe(1);
      expect(fallback.characterCount(ch.repeat(20)), `20 × ${label}`).toBe(20);
    }
    expect(fallback.characterCount("Shaun")).toBe(5);
    expect(fallback.characterCount("陳大文")).toBe(3);
  });

  it("still allows on the phone exactly what the server will save", async () => {
    // The server runs with a full Intl; ask it first, before the phone loses Segmenter.
    const verdicts = FALLBACK_SAMPLES.map(([label, raw]) => [label, raw, serverAccepts(raw)]);
    withoutSegmenter();
    const fallback = await freshClient();
    const disagreements = [];
    for (const [label, raw, serverOk] of verdicts) {
      const clientOk = fallback.displayNameError(raw) === "";
      if (clientOk !== serverOk) disagreements.push(`${label}: client ${clientOk ? "allows" : "refuses"}, server ${serverOk ? "allows" : "refuses"}`);
    }
    expect(disagreements).toEqual([]);
  });

  it("still lets you save 20 skin-tone emoji and refuses 21", async () => {
    withoutSegmenter();
    const fallback = await freshClient();
    expect(fallback.displayNameError(THUMB.repeat(20))).toBe("");
    expect(fallback.displayNameError(THUMB.repeat(21))).not.toBe("");
    expect(fallback.displayNameError(FAMILY.repeat(20))).toBe("");
    expect(fallback.displayNameError(FAMILY.repeat(21))).not.toBe("");
  });
});

// ───────────────────────────── entry sheet: the date label (R33) ─────────────────────────────

describe("entry date label (R33)", () => {
  it("says Today for today", () => {
    expect(dateLabel("2026-11-16", "2026-11-16")).toBe("Today, 16 Nov");
  });

  it("says Yesterday for yesterday", () => {
    expect(dateLabel("2026-11-15", "2026-11-16")).toBe("Yesterday, 15 Nov");
  });

  it("shows an earlier day this year as the day and month only", () => {
    expect(dateLabel("2026-11-12", "2026-11-16")).toBe("12 Nov");
    expect(dateLabel("2026-11-14", "2026-11-16")).toBe("14 Nov");
    expect(dateLabel("2026-01-01", "2026-11-16")).toBe("1 Jan");
  });

  it("doesn't call the same day of another month Today or Yesterday", () => {
    expect(dateLabel("2026-10-16", "2026-11-16")).toBe("16 Oct");
    expect(dateLabel("2026-10-15", "2026-11-16")).toBe("15 Oct");
  });

  it("shows the year for a day in a past year", () => {
    const label = dateLabel("2025-11-12", "2026-11-16");
    expect(label).toMatch(/^12 Nov/);
    expect(label).toContain("2025");
  });

  // GUESS: the year format matches the app's other dates ("Runs to 14 Dec 2026.", R44).
  it("writes a past year's date as '12 Nov 2025'", () => {
    expect(dateLabel("2025-11-12", "2026-11-16")).toBe("12 Nov 2025");
  });

  it("doesn't call the same date last year Today", () => {
    const label = dateLabel("2025-11-16", "2026-11-16");
    expect(label).not.toMatch(/today/i);
    expect(label).toContain("2025");
  });

  it("doesn't call the day before last year Yesterday", () => {
    const label = dateLabel("2025-11-15", "2026-11-16");
    expect(label).not.toMatch(/yesterday/i);
    expect(label).toContain("2025");
  });

  it("never calls tomorrow Today or Yesterday (the max-date rule allows it)", () => {
    const label = dateLabel("2026-11-17", "2026-11-16");
    expect(label).not.toMatch(/today|yesterday/i);
    expect(label).toContain("17 Nov");
  });

  // GUESS: the docs name only Today and Yesterday, so tomorrow is a plain date.
  it("shows tomorrow as a plain date", () => {
    expect(dateLabel("2026-11-17", "2026-11-16")).toBe("17 Nov");
  });

  it("says Yesterday across a month end", () => {
    expect(dateLabel("2026-11-30", "2026-12-01")).toBe("Yesterday, 30 Nov");
    expect(dateLabel("2026-01-31", "2026-02-01")).toBe("Yesterday, 31 Jan");
    expect(dateLabel("2026-02-28", "2026-03-01")).toBe("Yesterday, 28 Feb");
    expect(dateLabel("2026-03-31", "2026-04-01")).toBe("Yesterday, 31 Mar");
    expect(dateLabel("2026-12-01", "2026-12-01")).toBe("Today, 1 Dec");
  });

  // ADR 0029: "Yesterday" never carries a year, even when yesterday was last year.
  it("says Yesterday across New Year, without last year's number", () => {
    expect(dateLabel("2026-12-31", "2027-01-01")).toBe("Yesterday, 31 Dec");
  });

  it("says Today on New Year's Day without a year", () => {
    expect(dateLabel("2027-01-01", "2027-01-01")).toBe("Today, 1 Jan");
  });

  it("shows the year for two days before New Year's Day", () => {
    const label = dateLabel("2026-12-30", "2027-01-01");
    expect(label).not.toMatch(/yesterday|today/i);
    expect(label).toMatch(/^30 Dec/);
    expect(label).toContain("2026");
  });

  it("handles a leap day", () => {
    expect(dateLabel("2028-02-29", "2028-02-29")).toBe("Today, 29 Feb");
    expect(dateLabel("2028-02-29", "2028-03-01")).toBe("Yesterday, 29 Feb");
    expect(dateLabel("2028-02-28", "2028-02-29")).toBe("Yesterday, 28 Feb");
    expect(dateLabel("2028-02-29", "2028-11-16")).toBe("29 Feb");
  });

  it("doesn't call 28 Feb Yesterday on 1 Mar of a leap year", () => {
    const label = dateLabel("2028-02-28", "2028-03-01");
    expect(label).not.toMatch(/yesterday/i);
    expect(label).toBe("28 Feb");
  });

  it("shows the year past a leap day in an earlier year", () => {
    const label = dateLabel("2024-02-29", "2026-11-16");
    expect(label).toMatch(/^29 Feb/);
    expect(label).toContain("2024");
  });

  it("shows the year for tomorrow when tomorrow is next year", () => {
    const label = dateLabel("2027-01-01", "2026-12-31");
    expect(label).not.toMatch(/today|yesterday/i);
    expect(label).toMatch(/^1 Jan/);
    expect(label).toContain("2027");
  });

  it("shows the year for a day in a future year", () => {
    const label = dateLabel("2028-03-05", "2026-11-16");
    expect(label).toMatch(/^5 Mar/);
    expect(label).toContain("2028");
  });

  // GUESS: three-letter months; "Sep", not "Sept" (ADR 0003 writes "29 Sep").
  it("abbreviates every month to three letters", () => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    months.forEach((abbr, i) => {
      const mm = String(i + 1).padStart(2, "0");
      expect(dateLabel(`2026-${mm}-10`, "2026-12-31"), abbr).toBe(`10 ${abbr}`);
    });
  });

  it("reads the same on a phone in any timezone", () => {
    const cases = [
      ["2026-11-16", "2026-11-16", "Today, 16 Nov"],
      ["2026-11-15", "2026-11-16", "Yesterday, 15 Nov"],
      ["2026-11-12", "2026-11-16", "12 Nov"],
      ["2026-12-01", "2026-12-01", "Today, 1 Dec"],
      ["2026-11-30", "2026-12-01", "Yesterday, 30 Nov"],
      ["2027-01-01", "2027-01-01", "Today, 1 Jan"],
    ];
    for (const tz of ["America/Los_Angeles", "Pacific/Kiritimati", "UTC", "Asia/Singapore"]) {
      inZone(tz, () => {
        for (const [value, today, want] of cases) {
          expect(dateLabel(value, today), `${tz} ${value} on ${today}`).toBe(want);
        }
      });
    }
  });

  // GUESS: a cleared native date input gives "", and the label must not show
  // "Invalid Date", "NaN" or "undefined".
  it("doesn't print garbage when the date field is cleared", () => {
    let label;
    expect(() => {
      label = dateLabel("", "2026-11-16");
    }).not.toThrow();
    expect(String(label)).not.toMatch(/invalid|nan|undefined/i);
  });
});

// ───────────────────────────── period: month name ─────────────────────────────

describe("month name for a day", () => {
  const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  it("names every month", () => {
    NAMES.forEach((name, i) => {
      const mm = String(i + 1).padStart(2, "0");
      expect(formatMonthName(`2026-${mm}-15`), name).toBe(name);
    });
  });

  it("names the month on its first and last day", () => {
    expect(formatMonthName("2026-11-01")).toBe("November");
    expect(formatMonthName("2026-11-30")).toBe("November");
    expect(formatMonthName("2026-01-31")).toBe("January");
    expect(formatMonthName("2026-02-01")).toBe("February");
    expect(formatMonthName("2026-02-28")).toBe("February");
    expect(formatMonthName("2024-02-29")).toBe("February");
    expect(formatMonthName("2026-03-01")).toBe("March");
  });

  it("goes from December to January across New Year", () => {
    expect(formatMonthName("2026-12-31")).toBe("December");
    expect(formatMonthName("2027-01-01")).toBe("January");
  });

  it("names the same month on a phone in any timezone", () => {
    for (const tz of ["America/Los_Angeles", "Pacific/Kiritimati", "UTC", "Asia/Singapore"]) {
      inZone(tz, () => {
        expect(formatMonthName("2026-12-01"), tz).toBe("December");
        expect(formatMonthName("2026-11-30"), tz).toBe("November");
        expect(formatMonthName("2027-01-01"), tz).toBe("January");
        expect(formatMonthName("2026-12-31"), tz).toBe("December");
      });
    }
  });
});

// ───────────────────────────── hook: the device's local day (R33) ─────────────────────────────

describe("useLocalToday: the device's own day (R33)", () => {
  it("says it is already 2 Dec on a phone in Singapore at 00:30, while UTC is still 1 Dec", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T16:30:00Z"));
    expect(new Date().getDate()).toBe(2); // the zone switch took
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-12-02");
  });

  it("says 1 Dec on a phone set to UTC at the same instant", () => {
    setZone("UTC");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T16:30:00Z"));
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-12-01");
  });

  it("says it is still 30 Nov on a phone in Los Angeles when UTC has reached 1 Dec", () => {
    setZone("America/Los_Angeles");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-11-30");
  });

  it("returns a YYYY-MM-DD day key with zero-padded month and day", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-04T04:00:00Z")); // 12:00 on 4 Mar in Singapore
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-03-04");
  });

  it("moves to the next day at local midnight while on screen", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T15:59:00Z")); // 23:59 on 1 Dec in Singapore
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-12-01");
    advanceTo("2026-12-01T15:59:59Z"); // 23:59:59
    expect(result.current).toBe("2026-12-01");
    advanceTo("2026-12-01T16:01:00Z"); // 00:01 on 2 Dec in Singapore, still 1 Dec in UTC
    expect(result.current).toBe("2026-12-02");
  });

  it("moves at midnight even when it was mounted hours earlier", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T01:00:00Z")); // 09:00 on 1 Dec in Singapore
    const { result } = renderHook(() => useLocalToday());
    advanceTo("2026-12-01T15:59:00Z"); // 23:59
    expect(result.current).toBe("2026-12-01");
    advanceTo("2026-12-01T16:01:00Z"); // 00:01 on 2 Dec
    expect(result.current).toBe("2026-12-02");
  });

  it("keeps moving night after night", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z")); // 20:00 on 1 Dec
    const { result } = renderHook(() => useLocalToday());
    advanceTo("2026-12-01T16:01:00Z");
    expect(result.current).toBe("2026-12-02");
    advanceTo("2026-12-02T15:59:00Z");
    expect(result.current).toBe("2026-12-02");
    advanceTo("2026-12-02T16:01:00Z");
    expect(result.current).toBe("2026-12-03");
    advanceTo("2026-12-03T16:01:00Z");
    expect(result.current).toBe("2026-12-04");
  });

  it("moves across a month end and a year boundary at local midnight", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T15:58:00Z")); // 23:58 on 31 Dec in Singapore
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-12-31");
    advanceTo("2026-12-31T16:01:00Z"); // 00:01 on 1 Jan 2027 in Singapore
    expect(result.current).toBe("2027-01-01");
  });

  it("moves at midnight on a phone behind UTC", () => {
    setZone("America/Los_Angeles");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T07:00:00Z")); // 23:00 on 30 Nov in LA
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-11-30");
    advanceTo("2026-12-01T07:59:00Z"); // 23:59 on 30 Nov
    expect(result.current).toBe("2026-11-30");
    advanceTo("2026-12-01T08:01:00Z"); // 00:01 on 1 Dec
    expect(result.current).toBe("2026-12-01");
  });

  it("moves at midnight on the day the clocks go forward (a 23-hour day)", () => {
    setZone("America/New_York");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-08T05:30:00Z")); // 00:30 EST on 8 Mar
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-03-08");
    advanceTo("2026-03-09T03:59:00Z"); // 23:59 EDT on 8 Mar
    expect(result.current).toBe("2026-03-08");
    advanceTo("2026-03-09T04:01:00Z"); // 00:01 EDT on 9 Mar
    expect(result.current).toBe("2026-03-09");
  });

  it("moves at midnight, not an hour early, on the day the clocks go back (a 25-hour day)", () => {
    setZone("America/New_York");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-01T04:30:00Z")); // 00:30 EDT on 1 Nov
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-11-01");
    advanceTo("2026-11-02T04:30:00Z"); // 23:30 EST on 1 Nov
    expect(result.current).toBe("2026-11-01");
    advanceTo("2026-11-02T04:59:00Z"); // 23:59 EST on 1 Nov
    expect(result.current).toBe("2026-11-01");
    advanceTo("2026-11-02T05:01:00Z"); // 00:01 EST on 2 Nov
    expect(result.current).toBe("2026-11-02");
  });

  it("catches up when the app comes back to the front after the day changed while hidden", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T14:00:00Z")); // 22:00 on 1 Dec
    setVisibility("visible");
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe("2026-12-01");
    switchApp("hidden");
    // The phone sleeps: the clock jumps on, but no timer gets to run.
    vi.setSystemTime(new Date("2026-12-02T01:00:00Z")); // 09:00 on 2 Dec
    switchApp("visible");
    expect(result.current).toBe("2026-12-02");
  });

  it("catches up across a year boundary when the app comes back", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T12:00:00Z")); // 20:00 on 31 Dec
    setVisibility("visible");
    const { result } = renderHook(() => useLocalToday());
    switchApp("hidden");
    vi.setSystemTime(new Date("2027-01-01T02:00:00Z")); // 10:00 on 1 Jan 2027
    switchApp("visible");
    expect(result.current).toBe("2027-01-01");
  });

  it("keeps moving at the next midnight after catching up", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T14:00:00Z")); // 22:00 on 1 Dec
    setVisibility("visible");
    const { result } = renderHook(() => useLocalToday());
    switchApp("hidden");
    vi.setSystemTime(new Date("2026-12-02T01:00:00Z")); // 09:00 on 2 Dec
    switchApp("visible");
    expect(result.current).toBe("2026-12-02");
    advanceTo("2026-12-02T15:59:00Z"); // 23:59 on 2 Dec
    expect(result.current).toBe("2026-12-02");
    advanceTo("2026-12-02T16:01:00Z"); // 00:01 on 3 Dec
    expect(result.current).toBe("2026-12-03");
  });

  it("stays on the same day when the app comes back on the same day", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T02:00:00Z")); // 10:00 on 1 Dec
    setVisibility("visible");
    const { result } = renderHook(() => useLocalToday());
    const before = result.current;
    switchApp("hidden");
    vi.setSystemTime(new Date("2026-12-01T05:00:00Z")); // 13:00
    switchApp("visible");
    expect(result.current).toBe(before);
    expect(result.current).toBe("2026-12-01");
  });

  it("stays on the same day as hours pass before midnight", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z")); // 08:00 on 1 Dec
    const { result } = renderHook(() => useLocalToday());
    for (const iso of ["2026-12-01T04:00:00Z", "2026-12-01T10:00:00Z", "2026-12-01T15:00:00Z", "2026-12-01T15:59:30Z"]) {
      advanceTo(iso);
      expect(result.current, iso).toBe("2026-12-01");
    }
  });

  it("doesn't fall over when midnight passes or the app returns after it is gone", () => {
    setZone("Asia/Singapore");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T15:00:00Z")); // 23:00 on 1 Dec
    setVisibility("visible");
    const { unmount } = renderHook(() => useLocalToday());
    unmount();
    expect(() => {
      advanceTo("2026-12-02T16:30:00Z");
      switchApp("hidden");
      switchApp("visible");
    }).not.toThrow();
  });
});
