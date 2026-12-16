// The made-up student the video records: month mode, first day in the app
// Saturday 16 January 2027, seeded up to the day before D. Saved through the
// app's own models. No figure the video shows is written here; the app works
// them all out from these rows.
import User from "../../backend/models/User.js";
import Transaction from "../../backend/models/Transaction.js";
import { ALLOWANCE } from "./allowance.js";

// The app counts the streak from the first entry of any kind, so nothing is
// dated before this, the allowance included.
const FIRST_DAY = 16;

// Day of January 2027, what was bought, category, amount. Every day stays
// within its rolling budget, so the streak is 4 on the 19th and 5 on the 20th.
const SPENDING = [
  [16, "Chicken rice", "F & B", 4.5],
  [17, "Cai png", "F & B", 4.2],
  [17, "Bubble tea", "F & B", 5.5],
  [18, "Nasi lemak", "F & B", 4],
  [18, "MRT top-up", "Transport", 10],
];

const SAVINGS_TARGET = 100;

// A repeating entry. The seed writes only the rule; the app writes the entry on
// the 20th, when it is due.
const PHONE_PLAN = {
  description: "Phone plan",
  amount: 12,
  type: "expense",
  category: "Shopping",
  frequency: "monthly",
  dayOfMonth: 20,
  startKey: "2027-01-20",
};

const entry = (userId, day, type, description, category, amount) => ({
  userId,
  type,
  description,
  category,
  amount,
  // UTC midnight, as the app stores a "YYYY-MM-DD".
  date: new Date(Date.UTC(2027, 0, day)),
  month: 0,
  year: 2027,
});

export async function seedStory() {
  const joined = new Date(Date.UTC(2027, 0, FIRST_DAY, 2));
  const user = new User({
    googleId: "story-student",
    username: "weiling",
    email: "story@example.com",
    displayName: "Wei Ling",
    avatar: "cat",
    timezone: "Asia/Singapore",
    savingsByMonth: { "2027-0": SAVINGS_TARGET },
    recurring: [PHONE_PLAN],
    // Setup done and tours off, so nothing covers a shot.
    tours: ["setup.begun", "setup.savings", "setup.done", "setup.complete"],
    toursOff: true,
    createdAt: joined,
    updatedAt: joined,
  });
  // Without this, mongoose would date the account to the pinned day D.
  await user.save({ timestamps: false });
  await Transaction.insertMany([
    entry(user._id, FIRST_DAY, "income", "Monthly allowance", "Allowance", ALLOWANCE),
    ...SPENDING.map(([day, description, category, amount]) =>
      entry(user._id, day, "expense", description, category, amount)
    ),
  ]);
  return user;
}
