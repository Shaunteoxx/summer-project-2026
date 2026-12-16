# Black-box findings — instructions for the next session

A black-box test pass (2026-11-14 to 16) wrote 771 tests from the docs and the
function signatures, without reading the implementations. It found the bugs
below. The start-of-month Home bug is already fixed; the rest are open.

**To start:** say *"Read BLACKBOX_FINDINGS.md and fix everything in it."*

## How the open bugs are marked

Each open bug has one or more tests that currently fail **on purpose** and are
marked so CI stays green:

- Backend (`node:test`): `it("…", { todo: "known bug, see BLACKBOX_FINDINGS.md" }, …)`
- Frontend (Vitest): `it.fails("…", …)`

For each bug: fix the code, then **remove the marker** so the test is an
ordinary one, and confirm it passes. A frontend `it.fails` test starts failing
the moment the bug is fixed, which is the reminder to remove it.

Find them all with:

```bash
grep -rn "known bug, see BLACKBOX_FINDINGS" backend/test/blackbox
grep -rn "it.fails(" frontend/src
```

Do **not** change a test's expectation to make it pass. If an expectation looks
wrong, stop and ask.

## Run the tests

```bash
cd backend && npm test
cd frontend && npm test
```

Both must be fully green, with no `todo` and no `it.fails` left, when done.
Tests can flake under load; re-run a single file before believing a failure.

## The bugs, most important first

### 1. Home ignores a carried savings target
`GET /api/auth/home` is the only period-aware endpoint that does not
materialise a repeating savings target into a new month. `/api/streak`,
`/api/period`, `/api/accounts` and `/api/auth/me` all do. On the first load of
a month Home can show a budget without the reserve while the streak card
reserves it.
- Tests: `backend/test/blackbox/budget.blackbox.test.js` — "the homepage's
  first answer of the month already reserves it", "the homepage and the streak
  agree on the first load of a new month".
- Likely place: `backend/controllers/homeController.js`; the helper is
  `ensureCurrentMonthSavings` in `backend/lib/savingsCarry.js`. Keep it out of
  the shared period loader — the README explains why (friends' documents).

### 2. Deleting an account that a repayment was paid into succeeds
`DELETE /api/auth/accounts/:id` refuses when a transaction's `accountId` or a
transfer references the account, but not when a transaction's
`paidBackAccountId` does. The entry is left pointing at nothing.
- Test: `accountsAndMore.blackbox.test.js` — "refuses to delete one that a
  repayment was paid into". Expected: `409`, same message as the other cases.

### 3. Friend search returns 500 for a non-string query
`GET /api/friends/search?q=a&q=b` (or `?q[$ne]=x`) throws, because `q` arrives
as an array or object.
- Test: `accountsAndMore.blackbox.test.js` — "a query sent as an object or a
  list is refused, not a server error". Expected: any status under 500 (400,
  or an empty list).

### 4. A failed transactions load looks like an empty ledger
When `fetchTransactions` rejects, the Transactions page shows the error toast
but the body still says "Nothing Logged Yet … Add Your First Entry".
- Test: `frontend/src/blackbox/pages.blackbox.test.jsx` — "a failed load does
  not pretend the ledger is empty".
- Follow `design/COPY_CONVENTIONS.md` for whatever replaces it. Home has the
  same weakness when the *stats* request fails; worth fixing alongside.

### 5. Non-text input is coerced and saved
- A description, account name or category name sent as an object is stored as
  `"[object Object]"`; a number is stored as its string.
- An amount of `true` is stored as `1`, `[5]` as `5`.
- `checkAmount(0.004)` returns `{ value: 0 }` (the API itself rejects it, the
  helper does not).
- Tests: `logic.blackbox.test.js` (3), `authAndEntries.blackbox.test.js` (2),
  `accountsAndMore.blackbox.test.js` ("refuses a name that is not text", twice).
- Likely place: `backend/lib/entryFields.js`, plus the account and category
  handlers. Expected: `400`. Numeric strings such as `"12.5"` are still accepted
  today and no test forbids that — leave them working.

### 6. Monthly percentages can total 101%
`/api/summary/all` rounds saved and spent separately: $800 in, $700 out gives
13% + 88%.
- Test: `budget.blackbox.test.js` — "percentages are of that month's income
  and add up to 100". Derive one from the other.
- Careful: the README says the month-mode equivalence suite must not change.
  This is the summary controller, not the streak, so it should be unaffected —
  confirm `backend/test/streak.test.js` still passes.

### 7. `formatMoney` can print "-$0.00"
`formatMoney(-0.001)` and `formatMoney(0.3 - 0.1 - 0.2)` give `-$0.00`.
- Test: `frontend/src/lib/lib.blackbox.test.js` — "formatMoney never prints a
  negative zero". `AnimatedNumber` formats on its own and likely needs the same.

### 8. `badgeFor(undefined)` and `nextBadge(undefined)` throw
Also for `NaN`. A streak that has not loaded would crash the badge.
- Test: `lib.blackbox.test.js` — "a streak that has not loaded yet has no
  badge, rather than crashing the card".

### 9. Unknown category uses the light grey in dark mode
`categoryColor(getCategory("Nope"), true)` returns `FALLBACK_COLOR`, not
`FALLBACK_COLOR_DARK`. Shows up on entries filed under a deleted custom
category.
- Test: `lib.blackbox.test.js` — "an unknown category gets the dark fallback in
  dark mode, not the light one". A real custom category must keep its own
  colour in both themes (a passing test pins that).

### 10. The streak names a lapsed period differently
`/api/streak` returns `periodStatus: "inactive"` where `/api/period` and
`/api/auth/home` return `"lapsed"` or `"none"`.
- Test: `periods.blackbox.test.js` — "the streak names a lapsed period the way
  /api/period and home do".
- **Decided:** align it — see `docs/adr/0001-one-vocabulary-for-period-status.md`.
  `StreakCard` compares against `"inactive"` and must change with it.

## Noticed but not pinned by a test

Seen during the pass and left out of the list above. None has a failing test
yet. For each: **confirm it first** (reproduce, or read the code), write a test
that fails, then fix. Items marked *ask* are product calls — raise them with
Shaun rather than deciding.

### 11. A rate-limit response looks like being logged out
When the API answers `429`, the app drops to the login screen with no message.
Source: the saved "verifying UI" notes, not a test from this pass — reproduce
it before fixing. Expected: stay signed in and say the server is busy; only a
`401` should end the session. Likely place: `frontend/src/api/client.js` and
`useAuth`.

### 12. Transactions in term mode on the 1st reads as a new account
With a funded term and no entries yet in the new cycle, the page says "Nothing
Logged Yet. Your first entry takes about four taps." Same family as the Home
bug already fixed. Expected: an empty-this-month message that does not treat
the user as new. Reproduce with the `termOpts` fixture in
`frontend/src/blackbox/pages.blackbox.test.jsx`.

### 13. Month mode on the 1st greets an existing user as new — decided, ADR 0002
Home shows "Welcome" (not "Welcome back") and the "Nothing Logged Yet" state to
someone with months of history. Shaun's report was limited to period mode, so
this was left alone. Ask whether month mode should show last month's recent
entries or a "new month" message instead.

### 14. A one-month term starting on the 31st ends on the 27th — decided, ADR 0003
`termEnd("2026-01-31", 1)` is `2026-02-27`: 28 days, and the 28th is outside
the term. It follows from "the day before the same date N months on" with the
date clamped. The client mirrors the server, so both agree. Ask what the end
should be before changing either `backend/lib/period.js` or
`frontend/src/lib/period.js` — they must stay identical (a black-box test
cross-checks them).

### 15. Income logged late re-grades earlier days — decided, ADR 0004
The daily budget uses the whole period's income, whenever it was logged, so
income added on the 20th can turn a broken day on the 5th into a win. This
matches the README and is pinned by "uses the whole period's income, whenever
in the period it was logged" in `budget.blackbox.test.js`. Do not change it
without asking; changing it also breaks the month-mode equivalence suite.

### 16. Ledger day labels drop the year
An entry from a previous year is headed "31 Dec", identical to this year's.
Expected: add the year when it differs from the current one, as
`formatDayRange` already does. Likely place: `frontend/src/lib/ledger.js`.

### 17. The username inside the login token goes stale
`signToken` puts `username` in the JWT, so after a rename the token carries the
old name for up to seven days. Check whether anything reads it from the token
(`tokenUserId` only reads `id`). If nothing does, drop the claim.

### 18. `spentAmount` ignores the entry type
`spentAmount({ type: "income", amount: 100 })` returns `100`. Nothing calls it
that way today — `sumEntries` branches on type first — but `incomeAmount` is
type-aware and this one is not. Make it return `0` for income.

### 19. Blank bands while scrolling — check on a real phone
On Home and More, some preview-pane screenshots showed content cut off above
the tab bar mid-scroll, then fine on the next scroll. Possibly an artefact of
the preview pane. Check on an iPhone before spending time on it.

## Not tested at all

The black-box pass did not cover these. Add tests in the same style
(`backend/test/blackbox/`, `frontend/src/blackbox/`), and report what they find
rather than fixing silently.

- Google sign-in and the `/auth/callback` page.
- The service worker and the push settings screens (jsdom has no push service).
- The tours and the setup checklist (`frontend/src/tour/`).
- Double-tapping a save button: does it send two requests?
- Demo account expiry and eviction (`sweepExpiredDemoUsers`,
  `evictDemosToCap`, `POST /api/auth/demo/sample`).
- The rate limiter itself, the security headers and the cross-origin rules.
- A security review. Input validation and cross-user isolation were tested;
  nothing beyond that.

## Already fixed (2026-11-16)

Home said "Nothing Logged Yet" on the 1st of a month in term mode, and in days
mode when a period began the month before. `frontend/src/pages/HomePage.jsx`
now loads Recent by the period's own range (from the term's start in term
mode) and only shows the empty state when the stats show no money either.
Pinned by `frontend/src/blackbox/homeMonthStart.blackbox.test.jsx`.

**Still to do for it:** check it in the real app in term mode, following the
"verifying UI in the real app" notes — it has only been tested in jsdom.

## Before pushing

- `backup/local-main-2026-11-16` is a local-only branch holding five older
  refactor commits that the remote had already redone differently. Delete it
  once you are sure nothing in it is wanted.
- Work against local Mongo only.
- Pushing to `main` redeploys Vercel and Cloud Run. Get an explicit OK first.
- Vercel lands before Cloud Run; confirm the backend revision before calling a
  backend fix live.

---

# Second pass: the UI review (2026-12-01)

A second black-box pass covered the UI review (`integration/ui-review`,
4640150..9d16a1e). Five writers worked from a contract brief
(`.scratch/blackbox/ui-review/contract.md`, local) and the docs it cites, without
opening an implementation file. They wrote 416 tests in five files:

| File | Area | Tests |
|---|---|---|
| `backend/test/blackbox/displayName.blackbox.test.js` | display name API, friends never see it | 94 |
| `frontend/src/lib/uiReview.blackbox.test.js` | helpers, client–server mirror, `useLocalToday` | 84 |
| `frontend/src/blackbox/uiReviewHome.blackbox.test.jsx` | greeting, header, streak card, Edit Profile | 69 |
| `frontend/src/blackbox/uiReviewLedger.blackbox.test.jsx` | ledger, Account Activity, entry sheet, keypad | 73 |
| `frontend/src/blackbox/uiReviewScreens.blackbox.test.jsx` | calendar, Friends, Plan, More, Budget Period, Login | 96 |

It found **1 bug and 9 questions**. Shaun answered all nine on 2026-12-01 (ADRs 0023–0029): tickets 38, 64, 65, 66 and 68 carry the work, and findings 25, 26 and 28 confirmed what the app already does, so their tests now pin it. Each has a test that fails on purpose, marked
so CI stays green: `{ todo: "open question, see BLACKBOX_FINDINGS.md" }` in the
backend, `it.fails` in the frontend. Find them with:

```bash
grep -rn "open question, see BLACKBOX_FINDINGS" backend/test/blackbox
grep -rn "it.fails(" frontend/src/lib/uiReview.blackbox.test.js frontend/src/blackbox/uiReview*.jsx
```

Same rules as above: fix the code (or settle the question), then remove the
marker. A question's answer may instead delete or rewrite its test; nothing
else changes an expectation.

## The bug

### 20. The entry date input has no `max` — fixed (ticket 27)
The new-entry sheet's date input accepts any future date; the server refuses
past-tomorrow dates only after the sheet has closed. UI review #13 and ticket 14
keep "the existing max-date rule (today, or tomorrow for timezone skew)" on the
real `<input type="date">`.
- Test: `uiReviewLedger.blackbox.test.jsx` — "the date input can't be set past
  tomorrow (max is today, or tomorrow for timezone skew)".
- Expected: `max` is today's or tomorrow's day key, by the device's local day.
- Likely file: `frontend/src/components/EntryDetails.jsx`.
- Ticket: `.scratch/ui-review/issues/27`. Fixed 2026-12-01: `max` is the device's local today (or an edited entry's own later day) and moves at midnight, and a later date typed into the field is refused before the sheet closes; the test's marker is gone.

## Questions — *ask*

### 21. Display names that are invisible or hold control characters — fixed (ticket 68)
`PATCH /api/auth/profile` stores a name made only of zero-width characters
(U+200B, U+200D, U+2060), so Home would greet nobody visible, and stores line
breaks and control characters (NUL, BEL, ESC, tab) inside a name. ADR 0015
allows "any script and emoji" and clears blank names, but is silent on these.
- Tests: `displayName.blackbox.test.js` — "never keeps a name nobody can see
  (only zero-width characters)", "never stores a line break or control
  character inside the name".
- Ticket 68. Fixed 2026-12-01 (ADR 0023): the server refuses with 400 a name of
  only spaces and invisible characters (Unicode's default-ignorables, such as
  zero-width spaces and joiners, the word joiner, the byte-order mark and Hangul
  fillers, plus the braille blank), and any line break or control character left
  inside after trimming. `frontend/src/lib/displayName.js` refuses the same; both
  tests' markers are gone.

### 22. Deleting a transfer offers no Undo — fixed (ADR 0024, ticket 64)
Entry rows get the 10-second Undo toast; transfer rows get a toast with only
Dismiss. ADR 0013 reads as if both get Undo; ticket 04 said "undo toast
unchanged". Raised during the build, never answered.
- Test: `uiReviewLedger.blackbox.test.jsx` — "deleting a transfer takes it out,
  offers Undo, and Undo puts it back". Ticket 64 (needs-info).

### 23. Switching Expense to Income clears the amount — fixed (ADR 0025, ticket 65)
In the new-entry sheet, an amount entered as an expense is cleared when the type
is switched to Income. The docs don't say whether it should carry over.
- Test: `uiReviewLedger.blackbox.test.jsx` — "switching to Income after the
  amount is in relabels it Add Income". Ticket 65 (needs-info).

### 24. A failed leaderboard load has no Try Again — fixed (ADR 0026, ticket 38)
Ticket 08 lists "friends request failed" as a state to handle but not what it
shows. Today the page offers no retry.
- Test: `uiReviewScreens.blackbox.test.jsx` — "when the request fails, it offers
  Try Again". Ticket 38 (needs-info).

### 25. The Budget Period tab moves before Switch — decided, ADR 0027: correct as is; test now pins it
Tapping another mode's tab highlights it at once, while the confirm step waits.
UI review #18: "Nothing else changes in the panel until Switch is tapped" —
whether the tabs count as the panel isn't said.
- Test: `uiReviewScreens.blackbox.test.jsx` — "while a switch is proposed, the
  running mode's tab stays selected". Ticket 70 (needs-info).

### 26. The Stats day strip has no budget — decided, ADR 0028: correct as is; test now pins it
Ticket 06 says the strip shows "amount, budget and entry count" on Tracker and
Stats. Stats' calendar has no budgets by design (it spans months with
different targets), so its strip shows amount and count only. Likely answer:
keep it, delete the test.
- Test: `uiReviewScreens.blackbox.test.jsx` — "on Stats the strip also shows
  that day's budget". Ticket 69 (needs-info).

### 27. The display name's length error waits for Save — fixed (ticket 66)
Typing a 21st character shows nothing until Save is tapped; then the error
appears and nothing is sent. The docs only say the check is inline.
- Test: `uiReviewHome.blackbox.test.jsx` — "the over-cap error shows as you
  type, before Save". Ticket 66. Fixed 2026-12-01 (ADR 0023): Edit Profile
  checks the display name on every keystroke, so the 21st character shows the
  error at once and deleting it clears it; Save still sends nothing while it
  shows. The test's marker is gone.

### 28. "Yesterday" on 1 January carries no year — decided, ADR 0029: correct as is; test now pins it
On 1 Jan 2027 the entry date for 31 Dec 2026 reads "Yesterday, 31 Dec".
`dateLabel`'s doc says the year shows "only once it isn't this one", which
would make it "Yesterday, 31 Dec 2026". Two writers guessed opposite ways.
- Test: `uiReview.blackbox.test.js` — "adds last year to Yesterday on New
  Year's Day" (and `uiReviewLedger`'s passing "Yesterday, 31 Dec" test, which
  pins the other reading). Ticket 67 (needs-info).

## Noticed but not pinned by a test

- **A throw while working out the greeting blanks the whole app.**
  `greetingName` runs inside `TourProvider`, outside the app's error boundary,
  so an exception there leaves an empty page instead of the error screen. Seen
  only with a non-text display name, which the server never sends (ADR 0015),
  so not filed as a bug.
- **Stats' calendar history depends on the order of `/api/summary/all`.** If
  `fetchAllSummaries` returned months newest first, the Stats calendar would
  show only the current month with no pager. The order isn't documented or
  pinned by a backend test.
- **The restores row's "/ 5" is in the DOM at every width** and hidden by CSS
  above 360px (ADR 0019). Check with VoiceOver that it isn't read alongside the
  shields (ticket 19).

## Not covered by this pass

- Anything jsdom can't measure: the 12px and 44×44 floors, contrast,
  truncation at 320px and 375px (tickets 45–47), the Stats chart's height,
  bottom clearance, the restores row folding below 360px (ADR 0019), Home's hero
  stepping down (ADR 0022). The floor audit (`cd frontend && npm run audit`)
  covers the floors and contrast.
- Light and dark themes, beyond what the audit measures.
- VoiceOver and a real iPhone (ticket 19).
- The floor audit script itself (`frontend/scripts/audit/`), which has its own
  rules tests.
- Home's new-user greeting at the API level: `/api/auth/home` names no field
  for it.
- The More sheets beyond Delete Account and row names (Savings Target, Bank
  Accounts, Categories, Repeating Entries, Notifications, App Icon, Tours),
  the New Category panel (ticket 26) and Move Money (ticket 30): their tickets
  were floors only.
- The follow-up tickets 20–63 filed during the build.

Corrected as bad tests (they misread the contract): a non-text display name
reaching the greeting (ADR 0015 refuses it with 400, so `/me` and `/home` never
send one), an empty leaderboard (README: the board is "you + friends"), and the
keypad result's sign (the contract doesn't fix how the result is written).

---

# Promo video v2 pass (2026-12-16)

A second black-box pass, on `video/` after the v2 merge (6fdf2a4). Two writers worked from `.scratch/blackbox/promo-video-v2/contract.md` (the v2 spec, decisions v2-19 to v2-25, the README and the exported signatures) without opening an implementation file. They wrote 397 tests in `video/test/story.blackbox.test.js`, `timeline.blackbox.test.js` and `helpers.blackbox.test.js`. After #33 and #34 were decided, 392 pass and 5 fail on purpose (the four bugs below), marked `it.fails` with a comment pointing here. The video suite is green: 815 passed, 5 expected fail. Fix a bug, then turn its `it.fails` back into `it`.

## Bugs

### 29. The Buddy steps past the safe area's right edge when it squashes — fixed (ticket 13)
- **Tests:** `timeline.blackbox.test.js` › "stays inside the safe area, on every frame".
- **What's wrong:** the squash-and-stretch widens a Buddy standing near the right edge (x ≈ 852) past `SAFE.right` (972) by 14–19 px: frames 118–119 (the `hopOnto` crouch, right edge 986.4), 233–237 (the `catchAndToss` launch, up to 991.2) and 753–754 (the `hopIntoIcon` crouch, 986.4). Nothing in the build guards it.
- **Expected:** spec, Edges, Layout: "The Buddy, cards, captions, banners and HUD frame stay inside the 9:16 safe area." The drawn box, stretch included, stays inside `SAFE` on every frame, or the build fails.
- **Likely file:** `video/src/timeline/pieces/buddy.js` (the place check) and the right-hand spots in `video/src/timeline/pieces/actions.js`.

### 30. The Buddy covers the number beat's focus as it starts the kopi toss — fixed (ticket 14)
- **Tests:** `timeline.blackbox.test.js` › "never covers a zoom target from the moment it is in focus to the end of its beat".
- **What's wrong:** on frames 203–205, the last three of the `number` beat, the Buddy has already begun the `kopi` beat's `catchAndToss` and is in the air (cup top y ≈ 764) over the zoomed "left to spend today" line. Seen on the fixture voice (0.3 s a word); the real master's place check passed, so it depends on line timing.
- **Expected:** ticket 07 and the spec's refusals: the Buddy never covers a beat's focus box while it is in focus; a build that would is refused.
- **Likely file:** `video/src/timeline/pieces/buddy.js` (the place check covers the Buddy at rest, not an action that starts early) and `catchAndToss` in `actions.js`.

### 31. The story's control port accepts a list for the day — fixed (ticket 15)
- **Tests:** `story.blackbox.test.js` › "the control port refuses hostile input › refuses a list where the day text is expected and leaves the day on D"; "the story on D+1 › refuses hostile input on D+1 without moving the day".
- **What's wrong:** `POST /day` with `{"day":["D+1"]}` is accepted and moves the day; `GET /day` then returns `day: ["D+1"]`, an array. `{"day":["D"]}` on D+1 moves it back to D.
- **Expected:** a 4xx, and the day unchanged, as for every other bad body (a day not in the story already gets 400).
- **Likely file:** `video/story/server.js`, the `POST /day` handler.

### 32. The no-writes guard misses a lowercase `patch` — fixed (ticket 16)
- **Tests:** `helpers.blackbox.test.js` › "checkNoWrites › fails the run on a lowercase patch, as fetch sends it, naming the shot, the method and the request".
- **What's wrong:** `checkNoWrites` passes a request whose method is `patch`. `fetch()` uppercases `post`, `put` and `delete` but sends `patch` as written, so a lowercase `patch` can reach the wire during the period-sheet shot unnoticed.
- **Expected:** ticket 02: "Any write request (POST, PUT, PATCH, DELETE) during this shot fails the run, naming the request."
- **Likely file:** `video/scripts/record/figures.js`.

## Questions — *ask*

### 33. How steady is "nearly steady" for the music between lines? — decided 2026-12-16 (v2-26): up to about 2 dB; the test now pins it
- **Tests:** `timeline.blackbox.test.js` › "stays nearly steady between lines (v2-22), with no 4 dB rise" (asserts under 1.5 dB).
- **Seen:** on the fixture voice the music rises 1.9 dB in each 0.3 s gap (−19.7 dB in lines, about −17.8 dB between); on the real master ticket 11 measured about 1 dB. The duck is still built at 4 dB and its ramps keep it short. Shaun approved the master with that sound (v2-25).
- **Ask:** accept up to about 2 dB (relax the test), or take the between-lines rise out entirely?

### 34. Should the recorder and caption helpers refuse junk input? — decided 2026-12-16 (v2-27): no, they trust their callers; the 17 tests now pin that
- **Tests:** `helpers.blackbox.test.js`: `toSrt` "refuses a rate of 0, −30, NaN, undefined, "30""; `formatMoney` "gives no figure the app did not produce for NaN, "abc", undefined, {}" (it returns "$NaN"); `checkNoWrites` "does not pass quietly for a request that is" missing its method, a list or a number for the method; `checkRepeatRow` "refuses a list for the name / amount"; `toClipBox` "refuses "box", a text coordinate, a NaN coordinate".
- **Seen:** each accepts the value and carries on. Their inputs come from the app's API, Chrome and the script's own 30 fps, and a junk figure would already fail the screen-text check.
- **Ask:** harden them, or record that they trust their callers and change these tests to pin today's behaviour?

## Noticed but not pinned by a test
- `formatMoney(Infinity)` gives "$∞" and `-Infinity` gives "-$∞"; the test's pattern doesn't catch "∞".
- `drawingFrom` and `frameOfDrawing` are offset by one frame: `frameOfDrawing` starts drawings at 0, 3, 5, 8, 10; `drawingFrom` changes at 1, 3, 6, 8, 11, so the first drawing is held one frame and `drawingFrom(frameOfDrawing(1))` is 2. The Buddy track itself passes the 2/3-frame test.
- Both of those helpers return `-0` at frame 0.

## Not covered by this pass
- The recorder run end to end, the voice step, the render, the mix and its loudness, `npm run make` and its process clean-up, and the music fetch: the spec checks these by running them.
- The Buddy's look and motion, the React layers and the cover's rendering (checked by review stills and on the iPhone).
- `fitsBanner` directly (the contract doesn't give its `style`); over-long banners are covered through `buildTimeline`.
- `checkLeaderboard` against a three-row card: the recorder checks the full Friends screen, so it doesn't arise.
