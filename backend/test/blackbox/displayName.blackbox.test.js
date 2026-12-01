// Black-box API tests: the optional display name that only greets you.
// Expectations come from ADR 0015, ADR 0006, ticket 12 and the UI-review
// contract (R1–R8): set through PATCH /api/auth/profile, read back on /me and
// on Home's stats under `displayName`; trimmed; blank or only spaces clears
// it; any script and emoji; at most 20 characters as a person counts them and
// no single character over 32 code units; anything that isn't text is a 400;
// friends only ever see and search each other by username; deleting an
// account or a demo leaves nothing behind.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { boot } from "./_harness.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse("2026-03-10T04:00:00.000Z"); // midday in Singapore

let api;
let clock = START;
const advance = (ms) => {
  clock += ms;
  api.setNow(new Date(clock).toISOString());
};

before(async () => {
  api = await boot("bbdisplayname", { now: new Date(START).toISOString(), host: "127.0.0.1" });
});
after(async () => { await api.stop(); });
// Each test runs 16 minutes after the last, so the 300-requests-per-15-minutes
// limit and the demo-start limit never carry over from one test to the next.
beforeEach(() => { advance(16 * MINUTE); });

// ─────────────────────────────── helpers ────────────────────────────────

let n = 0;
const uniq = () => { n += 1; return n; };
// A username is 3–20 letters, numbers or underscores.
const handle = (prefix) => `${prefix}_${uniq()}`;
const fresh = (overrides = {}) => api.makeUser(overrides);

const patch = (token, body) => api.call("/api/auth/profile", token, "PATCH", body);
const patchRaw = (token, json) => api.call("/api/auth/profile", token, "PATCH", json);
const me = async (token) => {
  const r = await api.call("/api/auth/me", token);
  assert.equal(r.status, 200, `/me → ${r.status}`);
  return r.body;
};
const home = async (token) => {
  const r = await api.call(`/api/auth/home?today=${api.today()}`, token);
  assert.equal(r.status, 200, `/home → ${r.status}`);
  return r.body;
};
// What /me and Home each say the display name is.
const shown = async (token) => {
  const [m, h] = await Promise.all([me(token), home(token)]);
  return { me: m.displayName, home: h.displayName };
};
const expectShown = async (token, value, why = "") => {
  const s = await shown(token);
  assert.equal(s.me, value, `/me ${why}`);
  assert.equal(s.home, value, `/home ${why}`);
};
// Same, but blind to Unicode normalisation (é typed as e + ◌́ may be stored as é).
const nfc = (s) => (typeof s === "string" ? s.normalize("NFC") : s);
const expectShownNfc = async (token, value, why = "") => {
  const s = await shown(token);
  assert.equal(nfc(s.me), nfc(value), `/me ${why}`);
  assert.equal(nfc(s.home), nfc(value), `/home ${why}`);
};
const setName = async (token, value) => {
  const r = await patch(token, { displayName: value });
  assert.equal(r.status, 200, `setting ${JSON.stringify(value)} → ${r.status} ${JSON.stringify(r.body)}`);
  return r;
};
const expectRefusal = (r, why) => {
  assert.equal(r.status, 400, `${why} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  assert.equal(typeof r.body.message, "string", `${why}: no message`);
  assert.ok(r.body.message.length > 0, `${why}: empty message`);
};

const befriend = async (a, b) => {
  assert.equal((await api.call(`/api/friends/request/${b.id}`, a.token, "POST", {})).status, 200);
  assert.equal((await api.call(`/api/friends/accept/${a.id}`, b.token, "POST", {})).status, 200);
};
const search = async (token, q) => {
  const r = await api.call(`/api/friends/search?q=${encodeURIComponent(q)}`, token);
  assert.equal(r.status, 200, `search ${q} → ${r.status}`);
  return r.body;
};
const comparison = (token) => api.call(`/api/friends/comparison?today=${api.today()}`, token);
// Neither the key nor any of these values appears anywhere in a response.
const carriesNoDisplayName = (body, names, where) => {
  const text = JSON.stringify(body);
  assert.ok(!text.includes('"displayName"'), `${where} carries a displayName key: ${text.slice(0, 300)}`);
  for (const name of names) assert.ok(!text.includes(name), `${where} shows the display name "${name}": ${text.slice(0, 300)}`);
};

const startDemo = async () => {
  const r = await api.call("/api/auth/demo", null, "POST");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const profile = await me(r.body.token);
  return { token: r.body.token, id: profile.id, username: profile.username };
};

// Every collection that holds a document mentioning this text.
const traces = async (text) => {
  const found = [];
  for (const { name } of await mongoose.connection.db.listCollections().toArray()) {
    const docs = await mongoose.connection.db.collection(name).find().toArray();
    for (const doc of docs) if (JSON.stringify(doc).includes(text)) found.push(name);
  }
  return found.sort();
};

// ───────────────────── set, change and clear (R1, R3, R7) ─────────────────────

describe("setting, changing and clearing the display name", () => {
  // GUESS: the docs only say a blank name falls back to the username; "" is what a clear stores (contract: parseDisplayName returns "" to clear), so a new account is taken to start the same way.
  it("a new account has no display name, on /me and on Home alike", async () => {
    const { token } = await fresh();
    await expectShown(token, "", "for a new account");
  });

  it("saves it, and the save, /me and Home all answer the same name", async () => {
    const { token, user } = await fresh();
    const r = await setName(token, "Mei Ling");
    assert.equal(r.body.displayName, "Mei Ling");
    assert.equal(r.body.username, user.username, "the save answers with the user");
    await expectShown(token, "Mei Ling");
  });

  it("changes it", async () => {
    const { token } = await fresh();
    await setName(token, "Mei");
    const r = await setName(token, "Mei Ling Tan");
    assert.equal(r.body.displayName, "Mei Ling Tan");
    await expectShown(token, "Mei Ling Tan");
  });

  it("clears it when sent blank, leaving the username to greet you", async () => {
    const { token, user } = await fresh();
    await setName(token, "Mei");
    const r = await setName(token, "");
    assert.equal(r.body.displayName, "");
    await expectShown(token, "", "after clearing");
    assert.equal((await me(token)).username, user.username);
  });

  it("clears it when sent only spaces, tabs or line breaks", async () => {
    const { token } = await fresh();
    for (const blank of [" ", "     ", "\t", "\n", " \t\r\n "]) {
      await setName(token, "Mei");
      const r = await setName(token, blank);
      assert.equal(r.body.displayName, "", JSON.stringify(blank));
      await expectShown(token, "", `after ${JSON.stringify(blank)}`);
    }
  });

  // GUESS: "only spaces" taken to include the no-break and full-width (ideographic) spaces a phone keyboard can type; a person sees nothing there.
  it("clears it when sent only no-break or full-width spaces", async () => {
    const { token } = await fresh();
    for (const blank of [" ", "　", "  　"]) {
      await setName(token, "Mei");
      const r = await patch(token, { displayName: blank });
      assert.equal(r.status, 200, JSON.stringify(blank));
      await expectShown(token, "", `after ${JSON.stringify(blank)}`);
    }
  });

  // GUESS: a name made only of invisible characters is blank to a person; it should clear (or be refused), never be kept as an invisible greeting.
  it("never keeps a name nobody can see (only zero-width characters)", { todo: "open question, see BLACKBOX_FINDINGS.md" }, async () => {
    const { token } = await fresh();
    for (const invisible of ["​", "​​​", "‍", "⁠"]) {
      await setName(token, "Mei");
      const r = await patch(token, { displayName: invisible });
      const now = (await me(token)).displayName;
      assert.ok(
        (r.status === 200 && now === "") || (r.status === 400 && now === "Mei"),
        `${JSON.stringify(invisible)} → ${r.status}, stored ${JSON.stringify(now)}`,
      );
    }
  });

  it("trims spaces around it and keeps the ones inside", async () => {
    const { token } = await fresh();
    const r = await setName(token, "   Mei Ling  ");
    assert.equal(r.body.displayName, "Mei Ling");
    await expectShown(token, "Mei Ling");
    await setName(token, "\tAh  Boy\n");
    await expectShown(token, "Ah  Boy");
  });

  // GUESS: trimming covers the no-break and full-width spaces too (JavaScript's own trim does).
  it("trims no-break and full-width spaces around it", async () => {
    const { token } = await fresh();
    await setName(token, "　陈美玲　");
    await expectShown(token, "陈美玲");
    await setName(token, " Zoë ");
    await expectShown(token, "Zoë");
  });

  it("accepts any script and emoji and gives them back as typed", async () => {
    const { token } = await fresh();
    for (const name of ["陈美玲", "محمد علي", "Zoë", "Ζωή", "Владимир", "สมชาย", "தமிழ்செல்வி", "김민준", "🐼", "Mei 🐼", "👩🏽‍💻 Dev", "Siti 🇲🇾"]) {
      const r = await setName(token, name);
      assert.equal(nfc(r.body.displayName), nfc(name), name);
      await expectShownNfc(token, name, name);
    }
  });

  it("keeps text that looks like a number, a boolean or null as text", async () => {
    const { token } = await fresh();
    for (const name of ["007", "0", "true", "false", "null", "[]", "{}", "NaN"]) {
      const r = await setName(token, name);
      assert.equal(r.body.displayName, name, `save answered ${JSON.stringify(r.body.displayName)}`);
      await expectShown(token, name, `for ${name}`);
    }
  });

  // GUESS: markup is just text in a name ("any script"); it should be kept verbatim, not stripped, escaped or refused (the client escapes on display).
  it("keeps markup-looking text verbatim", async () => {
    const { token } = await fresh();
    for (const name of ["<b>Mei</b>", "Tom & Jerry", "O'Brien \"OB\""]) {
      const r = await setName(token, name);
      assert.equal(r.body.displayName, name);
      await expectShown(token, name, name);
    }
  });

  it("signing out and back in keeps it", async () => {
    const { token, id } = await fresh();
    await setName(token, "Still Me");
    assert.equal((await api.call("/api/auth/logout", token, "POST")).status, 200);
    const again = api.signToken(await api.models.User.findById(id));
    await expectShown(again, "Still Me");
  });
});

// ─────────────────── anything that isn't text (R3, R7) ───────────────────

describe("a display name that isn't text is refused with 400 and nothing is saved", () => {
  const NOT_TEXT = [
    ["a list holding text", '["Mei"]'],
    ["an empty list", "[]"],
    ["a list of two names", '["Mei","Ling"]'],
    ["a list holding a number", "[5]"],
    ["an object", '{"name":"Mei"}'],
    ["an empty object", "{}"],
    ["a query operator", '{"$ne":""}'],
    ["a number", "42"],
    ["zero", "0"],
    ["negative zero", "-0"],
    ["a fraction", "1.5"],
    ["a number too big to hold", "1e400"],
    ["true", "true"],
    ["false", "false"],
  ];
  for (const [what, raw] of NOT_TEXT) {
    it(`refuses ${what}`, async () => {
      const { token } = await fresh();
      await setName(token, "Before Name");
      expectRefusal(await patchRaw(token, `{"displayName":${raw}}`), what);
      await expectShown(token, "Before Name", `after ${what}`);
    });
  }

  // GUESS: null could be read as "clear it", but R3 says anything that isn't text is a 400, and blank text is the documented way to clear.
  it("refuses null rather than treating it as a clear", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    expectRefusal(await patch(token, { displayName: null }), "null");
    await expectShown(token, "Before Name", "after null");
  });

  it("saves none of the other fields sent alongside it", async () => {
    const { token, user } = await fresh();
    await setName(token, "Before Name");
    const newHandle = handle("bbdn_keep");
    expectRefusal(await patch(token, { displayName: ["x"], avatar: "panda" }), "list + avatar");
    expectRefusal(await patch(token, { displayName: 7, username: newHandle }), "number + username");
    expectRefusal(await patch(token, { displayName: {}, toursOff: true, timezone: "Asia/Singapore" }), "object + tours");
    const profile = await me(token);
    assert.notEqual(profile.avatar, "panda");
    assert.equal(profile.username, user.username);
    assert.notEqual(profile.toursOff, true);
    assert.equal(profile.displayName, "Before Name");
  });

  it("a form-encoded body never stores anything but text", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    const form = { "Content-Type": "application/x-www-form-urlencoded" };
    const obj = await api.call("/api/auth/profile", token, "PATCH", "displayName[$ne]=x", form);
    assert.ok(obj.status < 500, `displayName[$ne] → ${obj.status}`);
    const list = await api.call("/api/auth/profile", token, "PATCH", "displayName[]=a&displayName[]=b", form);
    assert.ok(list.status < 500, `displayName[] → ${list.status}`);
    await expectShown(token, "Before Name", "after form-encoded objects");
    const plain = await api.call("/api/auth/profile", token, "PATCH", "displayName=Plain+Text", form);
    assert.ok(plain.status < 500, `displayName=Plain → ${plain.status}`);
    const now = (await me(token)).displayName;
    assert.ok(["Before Name", "Plain Text"].includes(now), `stored ${JSON.stringify(now)}`);
  });

  it("an operator or prototype trick in the body sets nothing", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    const set = await patchRaw(token, '{"$set":{"displayName":"Sneaky"}}');
    assert.ok(set.status < 500, `$set → ${set.status}`);
    const proto = await patchRaw(token, '{"__proto__":{"displayName":"Polluted"}}');
    assert.ok(proto.status < 500, `__proto__ → ${proto.status}`);
    const ctor = await patchRaw(token, '{"constructor":{"prototype":{"displayName":"Polluted"}}}');
    assert.ok(ctor.status < 500, `constructor → ${ctor.status}`);
    await expectShown(token, "Before Name", "after operator tricks");
    const other = await fresh();
    await expectShown(other.token, "", "for someone else after a prototype trick");
  });

  it("half an emoji (a lone surrogate) is no server error", async () => {
    const { token } = await fresh();
    const r = await patchRaw(token, '{"displayName":"Mei \\ud83d"}');
    assert.ok(r.status < 500, `lone surrogate → ${r.status}`);
    assert.equal(typeof (await me(token)).displayName, "string");
  });

  // GUESS: a greeting is one line; a line break or a control character is either refused or cleaned out, never stored.
  it("never stores a line break or control character inside the name", { todo: "open question, see BLACKBOX_FINDINGS.md" }, async () => {
    const { token } = await fresh();
    for (const name of ["Mei\nLing", "Mei\u0000Ling", "Mei\u0007", "Mei\u001BLing"]) {
      await setName(token, "Before Name");
      const r = await patch(token, { displayName: name });
      const now = (await me(token)).displayName;
      assert.ok(r.status === 200 || r.status === 400, `${JSON.stringify(name)} → ${r.status}`);
      assert.ok(![...now].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f), `${JSON.stringify(name)} stored as ${JSON.stringify(now)}`);
    }
  });
});

// ──────────── the cap: 20 characters as a person counts them (R4) ────────────

describe("the cap counts characters the way a person does", () => {
  const FAMILY = "\u{1F468}‍\u{1F469}‍\u{1F467}‍\u{1F466}"; // 👨‍👩‍👧‍👦, 11 code units
  const ENGLAND = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}"; // 🏴󠁧󠁢󠁥󠁮󠁧󠁿, 14 code units
  const ONE_CHARACTER = [
    ["Latin letters", "a"],
    ["Chinese characters", "陈"],
    ["accented letters typed as a letter plus an accent mark", "é"],
    ["precomposed accented letters", "é"],
    ["thumbs-up emoji with a skin tone", "\u{1F44D}\u{1F3FD}"],
    ["family emoji", FAMILY],
    ["country flags", "\u{1F1F8}\u{1F1EC}"], // 🇸🇬
    ["England flags (a tag sequence)", ENGLAND],
    ["keycap digits", "1️⃣"], // 1️⃣
    ["red hearts with their emoji selector", "❤️"], // ❤️
    ["Korean syllables typed as three jamo each", "한"], // 한
  ];
  for (const [what, one] of ONE_CHARACTER) {
    it(`takes 20 ${what} and refuses 21`, async () => {
      const { token } = await fresh();
      const twenty = one.repeat(20);
      const ok = await patch(token, { displayName: twenty });
      assert.equal(ok.status, 200, `20 ${what} → ${ok.status} ${JSON.stringify(ok.body)}`);
      assert.equal(nfc(ok.body.displayName), nfc(twenty));
      await expectShownNfc(token, twenty, `20 ${what}`);
      expectRefusal(await patch(token, { displayName: one.repeat(21) }), `21 ${what}`);
      await expectShownNfc(token, twenty, `after 21 ${what}`);
    });
  }

  it("counts a name mixing Latin, emoji, a flag and an accent as 20, and refuses one more", async () => {
    const { token } = await fresh();
    // "Shaun " 6 + family 1 + " " 1 + 🇸🇬 1 + " " 1 + "Téo" 3 (é as e + ◌́) + "!!!!!!!" 7 = 20
    const twenty = `Shaun ${FAMILY} \u{1F1F8}\u{1F1EC} Téo!!!!!!!`;
    assert.equal((await patch(token, { displayName: twenty })).status, 200);
    await expectShownNfc(token, twenty);
    expectRefusal(await patch(token, { displayName: `${twenty}!` }), "21 mixed");
    await expectShownNfc(token, twenty, "after 21 mixed");
  });

  it("counts letters and emoji alternating, ten of each, as 20", async () => {
    const { token } = await fresh();
    const twenty = "a\u{1F43C}".repeat(10); // a🐼 ×10
    assert.equal((await patch(token, { displayName: twenty })).status, 200);
    expectRefusal(await patch(token, { displayName: `${twenty}a` }), "21 alternating");
    await expectShown(token, twenty);
  });

  it("counts spaces inside the name but not the ones trimmed off", async () => {
    const { token } = await fresh();
    const padded = await patch(token, { displayName: `   ${"a".repeat(20)}   ` });
    assert.equal(padded.status, 200, "20 letters padded with spaces");
    assert.equal(padded.body.displayName, "a".repeat(20));
    expectRefusal(await patch(token, { displayName: `${"a".repeat(10)} ${"b".repeat(10)}` }), "20 letters with a space between");
    await expectShown(token, "a".repeat(20));
  });

  it("takes a single character of exactly 32 code units", async () => {
    const { token } = await fresh();
    const thirtyTwo = `x${"́".repeat(31)}`; // one letter carrying 31 accent marks
    const r = await patch(token, { displayName: thirtyTwo });
    assert.equal(r.status, 200, `32 code units → ${r.status} ${JSON.stringify(r.body)}`);
    await expectShown(token, thirtyTwo);
  });

  it("refuses a single character of 33 code units", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    expectRefusal(await patch(token, { displayName: `x${"́".repeat(32)}` }), "33 code units");
    await expectShown(token, "Before Name");
  });

  it("refuses emoji chained into one character longer than 32 code units", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    // Three families joined by zero-width joiners read as one character, 35 code units.
    expectRefusal(await patch(token, { displayName: `${FAMILY}‍${FAMILY}‍${FAMILY}` }), "ZWJ chain");
    // A thumbs-up carrying 16 skin tones is one character, 34 code units.
    expectRefusal(await patch(token, { displayName: `\u{1F44D}${"\u{1F3FD}".repeat(16)}` }), "stacked skin tones");
    // A short name with one such character still counts it.
    expectRefusal(await patch(token, { displayName: `Mei ${FAMILY}‍${FAMILY}‍${FAMILY}` }), "name with a ZWJ chain");
    await expectShown(token, "Before Name");
  });

  it("refuses a pile of marks stacked on one letter", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    expectRefusal(await patch(token, { displayName: `Z${"̶".repeat(60)}algo` }), "zalgo");
    await expectShown(token, "Before Name");
  });

  it("refuses a huge name and keeps the one it had", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    expectRefusal(await patch(token, { displayName: "x".repeat(5000) }), "5,000 letters");
    expectRefusal(await patch(token, { displayName: "\u{1F43C}".repeat(2000) }), "2,000 pandas");
    expectRefusal(await patch(token, { displayName: `${" ".repeat(3000)}${"b".repeat(21)}${" ".repeat(3000)}` }), "21 letters in a sea of spaces");
    await expectShown(token, "Before Name");
  });

  // GUESS: a body past the request size limit may be stopped by the body parser (413) before the cap (400); either is fine, a crash is not.
  it("refuses a name far past the request size limit without a server error", async () => {
    const { token } = await fresh();
    await setName(token, "Before Name");
    const r = await patch(token, { displayName: "x".repeat(2_000_000) });
    assert.ok([400, 413].includes(r.status), `2 MB → ${r.status}`);
    await expectShown(token, "Before Name");
  });

  // GUESS: the refusal names the limit, so a person knows how far over they are.
  it("the over-the-cap refusal says the limit is 20", async () => {
    const { token } = await fresh();
    const r = await patch(token, { displayName: "a".repeat(21) });
    expectRefusal(r, "21 letters");
    assert.match(r.body.message, /20/);
  });
});

// ─────────────── one value under one name everywhere (R5) ───────────────

describe("the save, /me and Home always agree", () => {
  it("through a set, a change, an emoji name and a clear", async () => {
    const { token } = await fresh();
    for (const value of ["Mei", "Mei Ling", "陈美玲 \u{1F43C}", "  padded  ", ""]) {
      const r = await setName(token, value);
      const s = await shown(token);
      assert.equal(s.me, r.body.displayName, `/me vs save for ${JSON.stringify(value)}`);
      assert.equal(s.home, r.body.displayName, `/home vs save for ${JSON.stringify(value)}`);
    }
  });

  it("a save that doesn't mention it still answers with it", async () => {
    const { token } = await fresh();
    await setName(token, "Mei");
    const r = await patch(token, { avatar: "panda" });
    assert.equal(r.status, 200);
    assert.equal(r.body.displayName, "Mei");
  });

  it("Home carries it in month, days and allowance (term) mode, with entries logged", async () => {
    const today = api.today();
    const month = await fresh();
    await setName(month.token, "Month Mei");
    assert.equal((await api.income(month.token, today, 500)).status, 201);
    assert.equal((await api.expense(month.token, today, 12)).status, 201);
    assert.equal((await home(month.token)).displayName, "Month Mei");

    const days = await fresh();
    await setName(days.token, "Days Dan");
    assert.equal((await api.call("/api/period/mode", days.token, "PUT", { mode: "days" })).status, 200);
    const p = await api.call("/api/period", days.token, "POST", { start: today, length: 14, today });
    assert.ok(p.status < 300, `start period → ${p.status} ${JSON.stringify(p.body)}`);
    assert.equal((await api.income(days.token, today, 300)).status, 201);
    assert.equal((await home(days.token)).displayName, "Days Dan");

    const term = await fresh();
    await setName(term.token, "Term Tia");
    assert.equal((await api.call("/api/period/mode", term.token, "PUT", { mode: "term" })).status, 200);
    const t = await api.call("/api/period/term", term.token, "POST", { start: today, months: 6, today });
    assert.ok(t.status < 300, `start term → ${t.status} ${JSON.stringify(t.body)}`);
    assert.equal((await api.income(term.token, today, 3000)).status, 201);
    assert.equal((await home(term.token)).displayName, "Term Tia");
  });

  // GUESS: an account saved before the field existed has no displayName at all in the database; it should read as blank ("") everywhere, like a new one.
  it("an account from before display names existed reads as blank and can still save its profile", async () => {
    const { token, user } = await fresh();
    await api.models.User.collection.updateOne({ _id: user._id }, { $unset: { displayName: "" } });
    const s = await shown(token);
    assert.equal(s.me, s.home, "/me and Home disagree for an old account");
    assert.equal(s.me, "");
    const r = await patch(token, { avatar: "cat" });
    assert.equal(r.status, 200);
    await setName(token, "Old Timer");
    await expectShown(token, "Old Timer");
  });
});

// ───────────── other profile fields and the username (R1, R6) ─────────────

describe("the display name and the rest of the profile stay independent", () => {
  it("avatar, timezone and tours still save without a display name and leave it alone", async () => {
    const { token } = await fresh();
    await setName(token, "Mei");
    const avatar = await patch(token, { avatar: "panda" });
    assert.equal(avatar.status, 200);
    assert.equal(avatar.body.avatar, "panda");
    const tz = await patch(token, { timezone: "Asia/Singapore" });
    assert.equal(tz.status, 200);
    assert.equal(tz.body.timezone, "Asia/Singapore");
    const tours = await patch(token, { toursOff: true });
    assert.equal(tours.status, 200);
    assert.equal(tours.body.toursOff, true);
    await expectShown(token, "Mei");
  });

  it("a profile save works for someone who never set a display name", async () => {
    const { token } = await fresh();
    const r = await patch(token, { avatar: "cat", timezone: "Asia/Singapore" });
    assert.equal(r.status, 200);
    assert.equal(r.body.avatar, "cat");
    await expectShown(token, "");
  });

  it("an empty save changes nothing", async () => {
    const { token } = await fresh();
    await setName(token, "Mei");
    const r = await patch(token, {});
    assert.ok(r.status < 500, `{} → ${r.status}`);
    await expectShown(token, "Mei");
  });

  it("changing the username leaves the display name", async () => {
    const { token } = await fresh();
    await setName(token, "Mei");
    const newHandle = handle("bbdn_renamed");
    const r = await patch(token, { username: newHandle });
    assert.equal(r.status, 200);
    assert.equal(r.body.username, newHandle);
    assert.equal(r.body.displayName, "Mei");
    await expectShown(token, "Mei");
  });

  it("changing the display name leaves the username, and search still finds it", async () => {
    const owner = await fresh({ username: handle("bbdn_handle") });
    const looker = await fresh();
    const r = await setName(owner.token, "Someone Else");
    assert.equal(r.body.username, owner.user.username);
    assert.equal((await me(owner.token)).username, owner.user.username);
    const found = await search(looker.token, owner.user.username);
    assert.deepEqual(found.map((u) => u.id), [owner.id]);
    assert.equal(found[0].username, owner.user.username);
  });

  it("a username and a display name sent together both save", async () => {
    const { token } = await fresh();
    const newHandle = handle("bbdn_both");
    const r = await patch(token, { username: newHandle, displayName: "Both At Once" });
    assert.equal(r.status, 200);
    assert.equal(r.body.username, newHandle);
    assert.equal(r.body.displayName, "Both At Once");
    await expectShown(token, "Both At Once");
    assert.equal((await me(token)).username, newHandle);
  });

  // GUESS: a refused save is refused whole; a valid display name isn't half-applied when the username beside it is bad.
  it("a refused username saves no display name", async () => {
    const taken = await fresh({ username: handle("bbdn_taken") });
    const { token, user } = await fresh();
    await setName(token, "Before Name");
    const bad = await patch(token, { username: "ab", displayName: "After Name" });
    assert.equal(bad.status, 400);
    const clash = await patch(token, { username: taken.user.username, displayName: "After Name" });
    assert.equal(clash.status, 409);
    await expectShown(token, "Before Name");
    assert.equal((await me(token)).username, user.username);
  });

  // GUESS: same as above the other way round: an over-the-cap display name refuses the whole save.
  it("a refused display name saves no username", async () => {
    const { token, user } = await fresh();
    await setName(token, "Before Name");
    const r = await patch(token, { username: handle("bbdn_nope"), displayName: "a".repeat(21) });
    expectRefusal(r, "21 letters with a new username");
    assert.equal((await me(token)).username, user.username);
    await expectShown(token, "Before Name");
  });
});

// ─────────────── friends see usernames only (R5, R6) ───────────────

describe("friends only ever see and search each other by username", () => {
  it("search finds a person by username and shows the username, not the display name", async () => {
    const looker = await fresh();
    const target = await fresh({ username: handle("Zebra") });
    await setName(target.token, "Quentin Quill");
    await setName(looker.token, "Looker Lou");
    const found = await search(looker.token, target.user.username.slice(0, 7));
    const hit = found.find((u) => u.id === target.id);
    assert.ok(hit, "search by username no longer finds them");
    assert.equal(hit.username, target.user.username);
    carriesNoDisplayName(found, ["Quentin Quill", "Looker Lou"], "search");
  });

  it("search by display name finds nobody", async () => {
    const looker = await fresh();
    const target = await fresh();
    await setName(target.token, "Quentin Quill");
    for (const q of ["Quentin Quill", "Quentin", "Quill", "quentin"]) {
      assert.deepEqual(await search(looker.token, q), [], `"${q}" found someone by display name`);
    }
  });

  // GUESS: display names aren't unique and may copy a username; doing so must not make you findable as that person.
  it("a display name copying someone's username doesn't make its owner findable by it", async () => {
    const looker = await fresh();
    const real = await fresh({ username: handle("Target") });
    const copier = await fresh();
    const r = await patch(copier.token, { displayName: real.user.username });
    assert.equal(r.status, 200, "a display name equal to someone's username was refused");
    const found = await search(looker.token, real.user.username);
    assert.deepEqual(found.map((u) => u.id), [real.id]);
  });

  it("a search sent as an object, a list or twice never matches by display name", async () => {
    const looker = await fresh();
    const target = await fresh();
    await setName(target.token, "Quentin Quill");
    for (const qs of ["q[$regex]=Quentin", "q[$ne]=x", "q[]=Quentin", "q=Quentin&q=Quill", `q=Quentin&q=${target.user.username}`]) {
      const r = await api.call(`/api/friends/search?${qs}`, looker.token);
      assert.ok(r.status < 500, `?${qs} → ${r.status}`);
      carriesNoDisplayName(r.body, ["Quentin Quill"], `?${qs}`);
    }
  });

  it("the friends list, requests and leaderboard name everyone by username, including you", async () => {
    const lastMonth = "2026-02-05";
    const viewer = await fresh({ username: handle("bbdn_viewer") });
    const friend = await fresh({ username: handle("bbdn_friend") });
    const asker = await fresh({ username: handle("bbdn_asker") });
    await setName(viewer.token, "Viewer Vee");
    await setName(friend.token, "Friendly Fay");
    await setName(asker.token, "Asking Abe");
    await befriend(viewer, friend);
    assert.equal((await api.call(`/api/friends/request/${viewer.id}`, asker.token, "POST", {})).status, 200);
    for (const u of [viewer, friend]) {
      assert.equal((await api.income(u.token, lastMonth, 1000)).status, 201);
      assert.equal((await api.expense(u.token, lastMonth, 300)).status, 201);
    }
    const NAMES = ["Viewer Vee", "Friendly Fay", "Asking Abe"];

    const list = await api.call("/api/friends", viewer.token);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.map((u) => u.username), [friend.user.username]);
    carriesNoDisplayName(list.body, NAMES, "friends list");

    const requests = await api.call("/api/friends/requests", viewer.token);
    assert.equal(requests.status, 200);
    assert.deepEqual(requests.body.map((u) => u.username), [asker.user.username]);
    carriesNoDisplayName(requests.body, NAMES, "requests");

    const board = await comparison(viewer.token);
    assert.equal(board.status, 200);
    const text = JSON.stringify(board.body);
    assert.ok(text.includes(friend.user.username), "the leaderboard doesn't name the friend by username");
    carriesNoDisplayName(board.body, NAMES, "leaderboard (viewer)");

    const theirs = await api.call("/api/friends", friend.token);
    assert.deepEqual(theirs.body.map((u) => u.username), [viewer.user.username]);
    carriesNoDisplayName(theirs.body, NAMES, "friend's list");
    carriesNoDisplayName((await comparison(friend.token)).body, NAMES, "leaderboard (friend)");
  });

  it("sending, accepting and declining a request never hands back the other person's display name", async () => {
    const a = await fresh();
    const b = await fresh();
    const c = await fresh();
    await setName(a.token, "Alpha Ann");
    await setName(b.token, "Bravo Ben");
    await setName(c.token, "Charlie Cy");
    const sent = await api.call(`/api/friends/request/${b.id}`, a.token, "POST", {});
    assert.equal(sent.status, 200);
    carriesNoDisplayName(sent.body, ["Bravo Ben"], "request response");
    const accepted = await api.call(`/api/friends/accept/${a.id}`, b.token, "POST", {});
    assert.equal(accepted.status, 200);
    carriesNoDisplayName(accepted.body, ["Alpha Ann"], "accept response");
    await api.call(`/api/friends/request/${b.id}`, c.token, "POST", {});
    const declined = await api.call(`/api/friends/decline/${c.id}`, b.token, "POST", {});
    assert.equal(declined.status, 200);
    carriesNoDisplayName(declined.body, ["Charlie Cy"], "decline response");
  });

  it("your own /me and Home never show a friend's or an asker's display name", async () => {
    const a = await fresh();
    const b = await fresh();
    const c = await fresh();
    await setName(b.token, "Bravo Ben");
    await setName(c.token, "Charlie Cy");
    await befriend(a, b);
    await api.call(`/api/friends/request/${a.id}`, c.token, "POST", {});
    const mine = await me(a.token);
    const homeStats = await home(a.token);
    for (const [where, body] of [["/me", mine], ["/home", homeStats]]) {
      const text = JSON.stringify(body);
      assert.ok(!text.includes("Bravo Ben") && !text.includes("Charlie Cy"), `${where} shows someone else's display name`);
    }
  });

  it("changing a display name changes nothing friends see", async () => {
    const a = await fresh();
    const b = await fresh();
    await befriend(a, b);
    const listBefore = (await api.call("/api/friends", a.token)).body;
    const searchBefore = await search(a.token, b.user.username);
    await setName(b.token, "Brand New Me");
    assert.deepEqual((await api.call("/api/friends", a.token)).body, listBefore);
    assert.deepEqual(await search(a.token, b.user.username), searchBefore);
    await setName(b.token, "");
    assert.deepEqual((await api.call("/api/friends", a.token)).body, listBefore);
  });

  it("a username change shows up for friends and in search, and the display name stays put", async () => {
    const a = await fresh();
    const b = await fresh();
    await setName(b.token, "Steady Name");
    await befriend(a, b);
    const newHandle = handle("bbdn_moved");
    assert.equal((await patch(b.token, { username: newHandle })).status, 200);
    assert.deepEqual((await api.call("/api/friends", a.token)).body.map((u) => u.username), [newHandle]);
    assert.deepEqual((await search(a.token, newHandle)).map((u) => u.id), [b.id]);
    await expectShown(b.token, "Steady Name");
  });
});

// ─────────────────────────── isolation ───────────────────────────

describe("nobody can change or read another person's display name", () => {
  it("a save pointed at someone else's id changes only your own", async () => {
    const a = await fresh();
    const b = await fresh();
    await setName(b.token, "Bee Herself");
    for (const body of [
      { id: b.id, displayName: "Hijacked" },
      { _id: b.id, displayName: "Hijacked" },
      { userId: b.id, displayName: "Hijacked" },
      { user: { _id: b.id }, displayName: "Hijacked" },
    ]) {
      const r = await patch(a.token, body);
      assert.ok(r.status < 500, `${JSON.stringify(body)} → ${r.status}`);
    }
    await expectShown(b.token, "Bee Herself", "for the other person");
  });

  it("a friend can't change your display name through any friends route", async () => {
    const a = await fresh();
    const b = await fresh();
    await setName(b.token, "Bee Herself");
    await befriend(a, b);
    await api.call(`/api/friends/request/${b.id}`, a.token, "POST", { displayName: "Hijacked" });
    await api.call(`/api/friends/accept/${b.id}`, a.token, "POST", { displayName: "Hijacked" });
    await api.call(`/api/friends/decline/${b.id}`, a.token, "POST", { displayName: "Hijacked" });
    await expectShown(b.token, "Bee Herself");
  });

  // GUESS: display names aren't unique (only usernames are); two people may both be "Alex Tan".
  it("two people may share a display name, and each keeps their own", async () => {
    const a = await fresh();
    const b = await fresh();
    await setName(a.token, "Alex Tan");
    const second = await patch(b.token, { displayName: "Alex Tan" });
    assert.equal(second.status, 200, `a second "Alex Tan" → ${second.status}`);
    await setName(a.token, "");
    await expectShown(a.token, "");
    await expectShown(b.token, "Alex Tan");
  });

  it("each person's /me and Home answer their own name", async () => {
    const a = await fresh();
    const b = await fresh();
    await setName(a.token, "Ann Only");
    await setName(b.token, "Ben Only");
    await expectShown(a.token, "Ann Only");
    await expectShown(b.token, "Ben Only");
  });
});

// ─────────────────────────── repeat ───────────────────────────

describe("the same save sent twice", () => {
  it("one after the other gives the same answer", async () => {
    const { token } = await fresh();
    const first = await setName(token, "Mei Ling");
    const second = await setName(token, "Mei Ling");
    assert.equal(second.body.displayName, first.body.displayName);
    await expectShown(token, "Mei Ling");
  });

  it("both at once, as from a double-tap, both succeed and leave the name sent", async () => {
    const { token } = await fresh();
    const answers = await Promise.all([patch(token, { displayName: "Double Tap" }), patch(token, { displayName: "Double Tap" })]);
    assert.deepEqual(answers.map((r) => r.status), [200, 200]);
    await expectShown(token, "Double Tap");
  });

  it("a double-tapped clear ends blank", async () => {
    const { token } = await fresh();
    await setName(token, "Mei");
    const answers = await Promise.all([patch(token, { displayName: "" }), patch(token, { displayName: "  " })]);
    assert.deepEqual(answers.map((r) => r.status), [200, 200]);
    await expectShown(token, "");
  });

  it("two different names at once end as one of them, whole", async () => {
    const { token } = await fresh();
    await Promise.all([patch(token, { displayName: "First Name" }), patch(token, { displayName: "Second Name" })]);
    const s = await shown(token);
    assert.ok(["First Name", "Second Name"].includes(s.me), `ended as ${JSON.stringify(s.me)}`);
    assert.equal(s.home, s.me);
  });

  it("a username and display name saved twice, also at once, never trips over the username being its own", async () => {
    const { token } = await fresh();
    const body = { username: handle("bbdn_twice"), displayName: "Twice Saved" };
    assert.equal((await patch(token, body)).status, 200);
    assert.equal((await patch(token, body)).status, 200);
    const answers = await Promise.all([patch(token, body), patch(token, body)]);
    assert.deepEqual(answers.map((r) => r.status), [200, 200]);
    await expectShown(token, "Twice Saved");
  });
});

// ─────────────────── deleting the account (R8) ───────────────────

describe("deleting the account leaves the display name nowhere", () => {
  it("nothing in the database still holds it, and nobody can find the account", async () => {
    const leaver = await fresh({ username: handle("bbdn_leaver") });
    const friend = await fresh();
    const asked = await fresh();
    const name = `Leaving Lee ${uniq()}`;
    await setName(leaver.token, name);
    await befriend(leaver, friend);
    assert.equal((await api.call(`/api/friends/request/${asked.id}`, leaver.token, "POST", {})).status, 200);
    assert.ok((await traces(name)).length > 0, "the display name was never stored");

    assert.equal((await api.call("/api/auth/me", leaver.token, "DELETE")).status, 200);

    assert.equal((await api.call("/api/auth/me", leaver.token)).status, 401);
    assert.deepEqual(await traces(name), [], "the display name is still stored somewhere");
    assert.deepEqual(await search(friend.token, leaver.user.username), []);
    assert.deepEqual(await search(friend.token, "Leaving Lee"), []);
    const list = (await api.call("/api/friends", friend.token)).body;
    assert.deepEqual(list, []);
    const requests = (await api.call("/api/friends/requests", asked.token)).body;
    assert.deepEqual(requests, []);
    const board = (await comparison(friend.token)).body;
    assert.ok(!JSON.stringify(board).includes(leaver.user.username), "the leaderboard still names the deleted account");
    carriesNoDisplayName(board, [name], "leaderboard after deletion");
  });

  it("someone with the same display name keeps theirs", async () => {
    const leaver = await fresh();
    const stayer = await fresh();
    await setName(leaver.token, "Same Same");
    await setName(stayer.token, "Same Same");
    assert.equal((await api.call("/api/auth/me", leaver.token, "DELETE")).status, 200);
    await expectShown(stayer.token, "Same Same");
  });
});

// ─────────────────── the demo account (R8, ADR 0006) ───────────────────

describe("the demo account and the display name", () => {
  // GUESS: whether a demo starts with a name is an open product call (ticket 12); taken as blank, so it is greeted by its username.
  it("a demo starts with no display name, on /me and on Home", async () => {
    const demo = await startDemo();
    await expectShown(demo.token, "", "for a fresh demo");
  });

  // GUESS: ADR 0006 keeps a demo's other profile settings editable and only blocks the username; the display name is seen by nobody else, so a demo may set it.
  it("a demo can set, change and clear its display name", async () => {
    const demo = await startDemo();
    const r = await patch(demo.token, { displayName: "Visitor Vi" });
    assert.equal(r.status, 200, `demo set → ${r.status} ${JSON.stringify(r.body)}`);
    assert.equal(r.body.displayName, "Visitor Vi");
    await expectShown(demo.token, "Visitor Vi");
    assert.equal((await patch(demo.token, { displayName: "Visitor Two" })).status, 200);
    await expectShown(demo.token, "Visitor Two");
    assert.equal((await patch(demo.token, { displayName: "   " })).status, 200);
    await expectShown(demo.token, "");
    assert.equal((await me(demo.token)).username, demo.username);
  });

  // GUESS: a demo's display name follows the same rules as anyone's (400 for non-text and over the cap), and nothing is saved.
  it("a demo's display name follows the same rules", async () => {
    const demo = await startDemo();
    await api.models.User.collection.updateOne({ _id: new mongoose.Types.ObjectId(demo.id) }, { $set: { displayName: "Before Name" } });
    for (const value of [["x"], { a: 1 }, 42, true, "a".repeat(21)]) {
      const r = await patch(demo.token, { displayName: value });
      assert.equal(r.status, 400, `demo ${JSON.stringify(value)} → ${r.status}`);
    }
    await expectShown(demo.token, "Before Name");
  });

  // GUESS: a demo still can't rename itself (ADR 0006); a display name sent with the username isn't half-applied.
  it("a demo trying to rename itself alongside a display name saves neither", async () => {
    const demo = await startDemo();
    const before = (await me(demo.token)).displayName;
    const r = await patch(demo.token, { username: handle("bbdn_demo"), displayName: "Sneaky Demo" });
    assert.ok(r.status >= 400 && r.status < 500, `→ ${r.status}`);
    assert.equal((await me(demo.token)).username, demo.username);
    await expectShown(demo.token, before);
  });

  it("real users can't find a demo by its display name or its username", async () => {
    const demo = await startDemo();
    const name = `Demo Dora ${uniq()}`;
    await api.models.User.collection.updateOne({ _id: new mongoose.Types.ObjectId(demo.id) }, { $set: { displayName: name } });
    const real = await fresh();
    assert.deepEqual(await search(real.token, "Demo Dora"), []);
    const byHandle = await search(real.token, demo.username);
    assert.ok(!byHandle.some((u) => u.id === demo.id), "a demo showed up in search");
    carriesNoDisplayName(byHandle, [name], "search for a demo");
  });

  it("a demo's display name is in Home's stats too", async () => {
    const demo = await startDemo();
    await api.models.User.collection.updateOne({ _id: new mongoose.Types.ObjectId(demo.id) }, { $set: { displayName: "Home Demo" } });
    await expectShown(demo.token, "Home Demo");
  });

  it("signing out of a demo leaves its display name nowhere", async () => {
    const demo = await startDemo();
    const name = `Gone Demo ${uniq()}`;
    await api.models.User.collection.updateOne({ _id: new mongoose.Types.ObjectId(demo.id) }, { $set: { displayName: name } });
    assert.ok((await traces(name)).length > 0, "the display name was never stored");
    assert.equal((await api.call("/api/auth/logout", demo.token, "POST")).status, 200);
    assert.deepEqual(await traces(name), []);
  });

  it("an expired demo's display name is swept with it when the next demo starts", async () => {
    const demo = await startDemo();
    const name = `Swept Sam ${uniq()}`;
    await api.models.User.collection.updateOne({ _id: new mongoose.Types.ObjectId(demo.id) }, { $set: { displayName: name } });
    assert.ok((await traces(name)).length > 0, "the display name was never stored");
    advance(24 * HOUR + MINUTE);
    await startDemo();
    assert.equal((await api.call("/api/auth/me", demo.token)).status, 401);
    assert.deepEqual(await traces(name), []);
  });
});
