import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    googleId: { type: String, required: true, unique: true },
    username: { type: String, required: true, unique: true, trim: true },
    // Case-normalized key closes the race left by case-insensitive pre-checks.
    usernameKey: { type: String, unique: true, sparse: true, select: false },
    email: { type: String, required: true, unique: true, lowercase: true },
    // ADR 0015: an optional name Home greets you by. Only you see it; friends
    // see and search the username. Checked in lib/displayName.js, not here,
    // because its cap counts characters as a person does, not code units.
    displayName: { type: String, default: "" },
    // A throwaway sandbox account created by the public "Try the demo" button.
    // One per visitor, not one shared account: a shared one had to be read-only
    // (one visitor's edits would show up for everybody), which meant the demo
    // refused every action it was advertising.
    isDemo: { type: Boolean, default: false },
    // When this demo account and everything it owns may be swept. Null on real
    // accounts. Not a Mongo TTL index: TTL would drop the user document and
    // leave its transactions, transfers, periods, terms and summaries behind,
    // so the sweep in lib/demoSeed.js cascades instead.
    demoExpiresAt: { type: Date, default: null },
    // A sandbox starts empty; this is set once the visitor asks for the sample
    // history, so the client can stop offering it.
    demoSampleLoaded: { type: Boolean, default: false },
    // Set while a sample load is under way, so two at once can't both seed
    // (ticket 37). A time rather than a flag, so a load that died part way
    // stops counting once it is clearly not running.
    demoSampleLockedAt: { type: Date, default: null },
    // Bumped on sign-out to invalidate every token already issued to this user.
    // Tokens carry the version they were signed with; a mismatch fails auth.
    tokenVersion: { type: Number, default: 0 },
    profilePicture: { type: String, default: "" },
    // Chosen animal avatar id (e.g. "cat"); empty = fall back to Google photo.
    avatar: { type: String, default: "" },
    // Days (YYYY-MM-DD) the user spent a "save" on to repair their streak.
    restoredDays: { type: [String], default: [] },
    // How the budget window is worked out. "month" derives it from the calendar
    // (and reads savingsByMonth below); "days" uses the BudgetPeriod rows the
    // user starts by hand; "term" slices a BudgetTerm into calendar-month
    // cycles, for one lump sum that has to last a while. Switching modes leaves
    // every other mode's data intact.
    budgetMode: { type: String, enum: ["month", "days", "term"], default: "month" },
    // Amount the user wants to set aside per month, keyed by "YYYY-M" (M is the
    // 0-based month). Reserved before the spendable daily budget is calculated.
    //
    // A missing key means "never set" and a stored 0 means "set to nothing" —
    // a distinction repeatSavings below depends on, so writers must store 0
    // rather than deleting the key.
    savingsByMonth: {
      type: Map,
      of: { type: Number, min: 0, max: 1e9 },
      default: {},
    },
    // Carry the savings target into each new calendar month instead of making
    // the user re-enter the same number. Materialised as a real savingsByMonth
    // entry for the current month only (see lib/savingsCarry.js) — never as a
    // read-time fallback, which would retroactively give past months a target
    // they never had and rewrite the streak. Month mode only; days mode keeps
    // its target on the BudgetPeriod row.
    repeatSavings: { type: Boolean, default: false },
    friends: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    friendRequests: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // Bank accounts the user splits their spending across — one card for
    // PayWave, another for PayNow. Embedded for the same reasons as
    // customCategories below: a handful per user, wanted on every page, and
    // they ride along with /api/auth/me instead of costing a request.
    //
    // No opening balance on purpose. An account's figure is this period's money
    // in it (income in − spent + transfers in − transfers out), which keeps it
    // consistent with everything else here and makes the per-account totals sum
    // to the period's income minus spending. It is deliberately not the bank's
    // balance; see ACCOUNTS_PLAN.md §2.2.
    accounts: [
      {
        name: { type: String, required: true, trim: true, maxlength: 24 },
        color: { type: String, required: true },
        archived: { type: Boolean, default: false },
      },
    ],
    // Entries that repeat on a schedule — rent, a subscription, an allowance.
    // Embedded like accounts above: a handful per user, and the materialiser in
    // lib/recurring.js runs on ordinary requests, where they arrive free on the
    // authenticated user rather than costing a query per request.
    //
    // A rule is a template, not a transaction. It produces real Transaction rows
    // on their due dates and has no further hold over them: correcting or
    // deleting one produced row leaves the rule alone, and deleting the rule
    // leaves its history alone.
    recurring: [
      {
        description: { type: String, required: true, trim: true, maxlength: 120 },
        amount: { type: Number, required: true, min: 0.01, max: 1e9 },
        type: { type: String, enum: ["income", "expense"], required: true },
        // Stored as a name, exactly as transactions store it, so a rule keeps
        // working if the custom category behind it is later deleted.
        category: { type: String, required: true, trim: true, maxlength: 40 },
        accountId: { type: mongoose.Schema.Types.ObjectId, default: null },
        frequency: { type: String, enum: ["monthly", "weekly"], required: true },
        // Monthly only. Clamped to the length of each month as it goes, so the
        // 31st means the 28th in February rather than skipping the month.
        dayOfMonth: { type: Number, min: 1, max: 31 },
        // Weekly only. 0 = Sunday, matching Date.getUTCDay().
        weekday: { type: Number, min: 0, max: 6 },
        // First day this rule may produce an entry for. Never in the past at
        // creation: a rule that back-filled would rewrite a streak that has
        // already been lived, the same trap lib/savingsCarry.js documents.
        startKey: { type: String, required: true },
        // Every occurrence on or before this day has been materialised. Null
        // until the first run. Advancing it is what makes catching up after a
        // week away produce each missed day exactly once.
        lastRunKey: { type: String, default: null },
        // Paused rules produce nothing, and resuming does not back-fill the
        // gap — the entries genuinely didn't happen while it was off.
        paused: { type: Boolean, default: false },
      },
    ],
    // IANA zone from the browser, e.g. "Asia/Singapore". Empty means never
    // captured, and the reminder job skips those rather than guessing UTC and
    // nudging someone at 5am.
    timezone: { type: String, default: "", maxlength: 64 },
    // Entries created on the user's current local day (ADR 0044's daily cap).
    // Keyed by that day, so a new day starts from zero without any reset job.
    // lib/writeQuota.js is the only writer.
    dailyWrites: {
      dayKey: { type: String, default: "" },
      count: { type: Number, default: 0 },
    },
    // Per notification type. Whether a device wants it lives on its
    // PushSubscription; this holds what is per person.
    //   hour         local hour; null falls back to the env default. Not in the UI.
    //   lastSentKey  the local day (YYYY-MM-DD) it was last sent for. A calendar
    //                day rather than a timestamp, so the repeated hour of a DST
    //                fall-back still only sends once.
    notifications: {
      dailyReminder: {
        hour: { type: Number, min: 0, max: 23, default: null },
        lastSentKey: { type: String, default: null },
      },
      morningBudget: {
        hour: { type: Number, min: 0, max: 23, default: null },
        lastSentKey: { type: String, default: null },
      },
    },
    // User-defined categories on top of the fixed built-in set.
    customCategories: [
      {
        name: { type: String, required: true, trim: true },
        type: { type: String, enum: ["income", "expense"], required: true },
        color: { type: String, required: true },
      },
    ],
    // The tours and tips this person has finished or skipped, as the client
    // names them: "home@1" for a page tour (the version lets a rewritten tour
    // show again), "setup.begun" and friends for the first-run quest. The
    // server keeps the set and nothing else; what each id means is the
    // client's business.
    //
    // On the account rather than in localStorage because an iPhone Home Screen
    // app doesn't share storage with Safari. Kept per device, adding the app
    // to the Home Screen — the moment someone is most likely to start using it
    // every day — would replay every tour they had already been through.
    tours: { type: [String], default: [] },
    // Nothing starts on its own. A replay asked for from More still runs:
    // asking for a tour is the opposite of having turned them off.
    toursOff: { type: Boolean, default: false },
  },
  { timestamps: true }
);

userSchema.pre("validate", function normalizeUsername() {
  if (this.username) this.usernameKey = this.username.trim().toLowerCase();
});

export default mongoose.model("User", userSchema);
