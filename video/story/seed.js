// The made-up student the video records: month mode, January 2027, seeded up to
// the day before D. Saved through the app's own models. No figure the video
// shows is written here; the app works them all out from these rows.
import User from "../../backend/models/User.js";
import Transaction from "../../backend/models/Transaction.js";

// Day of January 2027, what was bought, category, amount. Every day stays
// within its rolling budget except Friday the 15th, so the streak is 4 on the
// 19th and 5 on the 20th.
const SPENDING = [
  [1, "Chicken rice", "F & B", 4.5],
  [1, "Kopi", "F & B", 1.8],
  [2, "Movie ticket", "Entertainment", 13],
  [3, "Cai png", "F & B", 4.2],
  [3, "Phone plan", "Bills", 10],
  [4, "Chicken rice", "F & B", 4.5],
  [4, "MRT top-up", "Transport", 10],
  [5, "Nasi lemak", "F & B", 4],
  [5, "Kopi", "F & B", 1.8],
  [6, "Mala", "F & B", 8.5],
  [6, "Stationery", "Shopping", 6.8],
  [7, "Cai png", "F & B", 4.2],
  [7, "Bubble tea", "F & B", 5.5],
  [8, "Chicken rice", "F & B", 4.5],
  [8, "Shampoo", "Shopping", 8.4],
  [9, "Groceries", "F & B", 16],
  [10, "Laksa", "F & B", 6],
  [10, "Bubble tea", "F & B", 5.5],
  [11, "MRT top-up", "Transport", 10],
  [11, "Kopi", "F & B", 1.8],
  [12, "Chicken rice", "F & B", 4.5],
  [12, "Birthday present", "Shopping", 12],
  [13, "Mala", "F & B", 8.5],
  [13, "Teh", "F & B", 1.6],
  [14, "Yong tau foo", "F & B", 5.5],
  [14, "Kopi", "F & B", 1.8],
  [15, "Dinner with friends", "F & B", 32],
  [15, "Bubble tea", "F & B", 5.5],
  [16, "Chicken rice", "F & B", 4.5],
  [17, "Cai png", "F & B", 4.2],
  [17, "Bubble tea", "F & B", 5.5],
  [18, "Nasi lemak", "F & B", 4],
  [18, "MRT top-up", "Transport", 10],
];

const ALLOWANCE = 600;
const SAVINGS_TARGET = 100;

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
  const user = await User.create({
    googleId: "story-student",
    username: "weiling",
    email: "story@example.com",
    displayName: "Wei Ling",
    avatar: "cat",
    timezone: "Asia/Singapore",
    savingsByMonth: { "2027-0": SAVINGS_TARGET },
    // Setup done and tours off, so nothing covers a shot.
    tours: ["setup.begun", "setup.savings", "setup.done", "setup.complete"],
    toursOff: true,
  });
  await Transaction.insertMany([
    entry(user._id, 1, "income", "Monthly allowance", "Allowance", ALLOWANCE),
    ...SPENDING.map(([day, description, category, amount]) =>
      entry(user._id, day, "expense", description, category, amount)
    ),
  ]);
  return user;
}
