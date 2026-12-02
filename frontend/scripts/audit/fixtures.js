// The audit's throwaway accounts, in the in-memory database. `backend` imports
// a module from backend/ by its path there.
export async function makeFixtures(backend) {
  const { default: User } = await backend("models/User.js");
  const { default: Transaction } = await backend("models/Transaction.js");
  const { default: BudgetPeriod } = await backend("models/BudgetPeriod.js");
  const { default: BudgetTerm } = await backend("models/BudgetTerm.js");
  const { seedHistoryFor } = await backend("lib/demoSeed.js");
  const { periodEnd, termEnd } = await backend("lib/period.js");
  const { signToken } = await backend("middleware/auth.js");

  const now = new Date();
  const day = (offset) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  const ymd = (date) => date.toISOString().slice(0, 10);

  let seq = 0;
  const create = (fields) => {
    seq += 1;
    return User.create({
      googleId: `audit-${seq}`,
      username: fields.username ?? `audit_user_${seq}`,
      email: `audit${seq}@example.com`,
      avatar: "panda",
      // No tour covers what is being measured.
      toursOff: true,
      ...fields,
    });
  };
  const entry = (user, type, amount, offset, description, extra = {}) => {
    const date = day(offset);
    return Transaction.create({
      userId: user._id,
      type,
      amount,
      description,
      category: type === "income" ? "Allowance" : "F & B",
      date,
      month: date.getUTCMonth(),
      year: date.getUTCFullYear(),
      ...extra,
    });
  };

  const window = async (user) => {
    if (user.budgetMode === "days") {
      const start = (offset) => ymd(day(offset));
      for (const [offset, length] of [[-10, 30], [-50, 30]]) {
        await BudgetPeriod.create({
          userId: user._id,
          start: start(offset),
          end: periodEnd(start(offset), length),
          length,
          savingsTarget: 100,
        });
      }
    }
    if (user.budgetMode === "term") {
      const start = ymd(new Date(Date.UTC(now.getFullYear(), now.getMonth() - 2, 1)));
      await BudgetTerm.create({ userId: user._id, start, end: termEnd(start, 6), months: 6 });
    }
  };

  // A lived-in account: three months, two accounts and an archived one,
  // transfers, a custom category, repeating entries (one paused), a friend, a
  // request and a day to restore.
  const full = async (mode) => {
    const friend = await create({ username: `ana_${mode}` });
    const asker = await create({ username: `ben_${mode}` });
    const user = await create({ username: `sam_${mode}`, budgetMode: mode, repeatSavings: true });
    await seedHistoryFor(user, { months: 3, withAccounts: true });
    await seedHistoryFor(friend, { months: 3 });
    await window(user);
    await entry(user, "income", 600, -9, "Top up");
    await entry(user, "expense", 180, -1, "Concert");
    await entry(user, "expense", 6.5, 0, "Kopi");
    user.friends = [friend._id];
    user.friendRequests = [asker._id];
    user.customCategories = [{ name: "Climbing", type: "expense", color: "#7CB37C" }];
    // One account put away and one entry on hold, so the audit sees the tags
    // that stand in for dimming (ADR 0040).
    user.accounts.push({ name: "Old Card", color: "#7C8FB3", archived: true });
    user.recurring = [
      {
        description: "Gym membership",
        amount: 45,
        type: "expense",
        category: "Entertainment",
        frequency: "monthly",
        dayOfMonth: 3,
        startKey: ymd(day(1)),
        paused: true,
      },
      {
        description: "Spotify",
        amount: 11.98,
        type: "expense",
        category: "Entertainment",
        accountId: user.accounts[1]._id,
        frequency: "monthly",
        dayOfMonth: 28,
        startKey: ymd(day(1)),
      },
      // Already run today, so the ledger and Home's Recent list have a row
      // with a repeat badge to measure. Written here rather than left to the
      // app: the app's "today" can be the day before this script's in the
      // early hours, and the row must land in this month on the 1st. Income,
      // so today stays under budget and Home still shows that state.
      {
        description: "Pocket money",
        amount: 20,
        type: "income",
        category: "Allowance",
        frequency: "weekly",
        weekday: day(0).getUTCDay(),
        startKey: ymd(day(0)),
        lastRunKey: ymd(day(0)),
      },
    ];
    await user.save();
    await entry(user, "income", 20, 0, "Pocket money", {
      recurringId: user.recurring.find((r) => r.description === "Pocket money")._id,
      dueKey: ymd(day(0)),
    });
    friend.friends = [user._id];
    await friend.save();
    return user;
  };

  const users = {};
  for (const mode of ["month", "days", "term"]) {
    users[`full:${mode}`] = await full(mode);
    users[`new:${mode}`] = await create({ budgetMode: mode });
    const over = await create({ budgetMode: mode });
    await window(over);
    await entry(over, "income", 100, -9, "Allowance");
    await entry(over, "expense", 5000, 0, "Laptop");
    users[`over:${mode}`] = over;
    // Yesterday over budget with money still left: the streak offers a restore.
    const broken = await create({ budgetMode: mode });
    await window(broken);
    await entry(broken, "income", 1000, 0, "Allowance");
    await entry(broken, "expense", 600, -1, "Concert");
    users[`broken:${mode}`] = broken;
  }

  const lapsed = await create({ budgetMode: "days" });
  const start = ymd(day(-40));
  await BudgetPeriod.create({ userId: lapsed._id, start, end: periodEnd(start, 14), length: 14 });
  await entry(lapsed, "expense", 8, -35, "Lunch");
  users["lapsed:days"] = lapsed;

  // One entry, so loading the sample asks before replacing it.
  const demo = await create({ isDemo: true, demoExpiresAt: new Date(Date.now() + 86_400_000) });
  await entry(demo, "expense", 4, 0, "Kopi");
  users["demo:month"] = demo;

  return Object.fromEntries(Object.entries(users).map(([key, user]) => [key, signToken(user)]));
}
