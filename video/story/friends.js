// Wei Ling's three made-up friends, each an accepted friend, saved through the
// app's own models. The app works out their savings rates from these rows.
//
// The leaderboard only counts months that have finished, so what ranks them on
// day D+1 is December's. January's is the month still running.
import User from "../../backend/models/User.js";
import Transaction from "../../backend/models/Transaction.js";

// [year, month index, day, description, category, amount]; income has no category to pick.
const income = (year, month, amount) => [year, month, 1, "Monthly allowance", "Allowance", amount, "income"];
const spent = (year, month, day, description, category, amount) => [
  year, month, day, description, category, amount, "expense",
];

const FRIENDS = [
  {
    username: "maegan",
    avatar: "panda",
    entries: [
      income(2026, 11, 450),
      spent(2026, 11, 5, "Hawker lunches", "F & B", 121.5),
      spent(2026, 11, 12, "Concession pass", "Transport", 55.5),
      spent(2026, 11, 20, "Birthday dinner", "F & B", 84),
      income(2027, 0, 450),
      spent(2027, 0, 16, "Laksa", "F & B", 6.5),
    ],
  },
  {
    username: "shaun",
    avatar: "dog",
    entries: [
      income(2026, 11, 380),
      spent(2026, 11, 4, "Canteen meals", "F & B", 138),
      spent(2026, 11, 11, "MRT and bus", "Transport", 62),
      spent(2026, 11, 22, "Futsal court", "Entertainment", 78.4),
      income(2027, 0, 380),
      spent(2027, 0, 18, "Mee rebus", "F & B", 4.8),
    ],
  },
  {
    username: "junhao",
    avatar: "hamster",
    entries: [
      income(2026, 11, 420),
      spent(2026, 11, 3, "Bubble tea runs", "F & B", 96),
      spent(2026, 11, 9, "Game top-up", "Entertainment", 118),
      spent(2026, 11, 18, "Grab rides", "Transport", 89.3),
      spent(2026, 11, 27, "Sneakers", "Shopping", 58),
      income(2027, 0, 420),
      spent(2027, 0, 17, "Fried rice", "F & B", 5.5),
    ],
  },
];

export async function seedFriends(student) {
  const joined = new Date(Date.UTC(2026, 11, 1, 2));
  for (const { username, avatar, entries } of FRIENDS) {
    const friend = new User({
      googleId: `story-${username}`,
      username,
      email: `${username}@example.com`,
      avatar,
      timezone: "Asia/Singapore",
      friends: [student._id],
      createdAt: joined,
      updatedAt: joined,
    });
    // Dated before the story, not the pinned day.
    await friend.save({ timestamps: false });
    await Transaction.insertMany(
      entries.map(([year, month, day, description, category, amount, type]) => ({
        userId: friend._id,
        type,
        description,
        category,
        amount,
        // UTC midnight, as the app stores a "YYYY-MM-DD".
        date: new Date(Date.UTC(year, month, day)),
        month,
        year,
      }))
    );
    student.friends.push(friend._id);
  }
  await student.save({ timestamps: false });
}
