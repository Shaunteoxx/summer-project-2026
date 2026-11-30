// Every page and sheet the audit opens. `user` names a fixture (fixtures.js),
// `steps` are clicks that open things for real, `modes` limits the budget
// modes where the screen is the same in all three or only exists in some.
// The dev-only design harness (harness.html) is left out on purpose.

const css = (selector) => ({ css: selector });
const text = (value) => ({ text: value });

const MONTH = ["month"];
const page = (id, path, extra) => ({ id, path, user: "full", ...extra });
const sheet = (id, path, steps, extra) => ({ id, path, user: "full", steps, sheet: true, ...extra });

const entry = (...steps) => [css('[aria-label="Add a transaction"]'), ...steps];
const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export const SCREENS = [
  page("login", "/login", { user: null, modes: MONTH }),
  page("login-error", "/login?error=oauth", { user: null, modes: MONTH }),

  page("home", "/"),
  page("home-new", "/", { user: "new" }),
  page("home-overspent", "/", { user: "over" }),
  page("home-lapsed", "/", { user: "lapsed", modes: ["days"] }),
  page("home-demo", "/", { user: "demo", modes: MONTH }),
  sheet("home-replace-sample", "/", [text("Load Sample Data")], { user: "demo", modes: MONTH }),
  sheet("home-streak-badges", "/", [css('[data-tour="streak.count"] button')]),
  page("home-streak-broken", "/", { user: "broken" }),
  sheet("home-streak-restore", "/", [css('[data-tour="streak.restore"]')], { user: "broken" }),

  page("transactions", "/transactions"),
  page("transactions-new", "/transactions", { user: "new" }),
  page("transactions-no-match", "/transactions", {
    steps: [{ type: "zzzz", into: 'input[aria-label="Search transactions"]' }],
  }),
  sheet("entry-expense", "/transactions", entry()),
  sheet("entry-income", "/transactions", entry(text("Income"))),
  sheet("entry-new-category", "/transactions", entry(text("New"))),
  sheet("entry-calculator", "/transactions", entry(css('[aria-label^="Amount,"]'))),
  sheet("entry-account-picker", "/transactions", entry(css('[aria-label^="Paid from:"]'))),
  sheet("entry-edit", "/transactions", [css('button[aria-label="Edit Kopi"]')]),
  sheet("transactions-account-filter", "/transactions", [css('[data-tour="tx.account-filter"]')]),
  sheet("transactions-accounts", "/transactions", [css('[data-tour="tx.accounts"] button')]),
  sheet("transactions-transfer", "/transactions", [
    css('[data-tour="tx.accounts"] button'),
    css('[data-tour="tx.transfer"]'),
  ]),
  sheet("transactions-transfer-keypad", "/transactions", [
    css('[data-tour="tx.accounts"] button'),
    css('[data-tour="tx.transfer"]'),
    css("#transfer-amount"),
  ]),

  page("tracker", "/tracker"),
  page("tracker-new", "/tracker", { user: "new" }),
  page("tracker-chart", "/tracker", { steps: [css('[aria-label="Chart view"]')] }),
  sheet("tracker-day", "/tracker", [css('[data-testid="day-strip"]')]),

  page("stats", "/stats"),
  page("stats-per-month", "/stats", { steps: [text("Per Month")] }),
  page("stats-new", "/stats", { user: "new" }),

  page("plan", "/plan"),
  page("plan-new", "/plan", { user: "new" }),

  page("friends", "/friends"),
  page("friends-empty", "/friends", { user: "new", modes: MONTH }),

  page("more", "/more"),
  page("more-new", "/more", { user: "new" }),
  sheet("more-edit-profile", "/more", [css('[aria-label="Edit profile"]')], { modes: MONTH }),
  sheet("more-budget-period", "/more", [css('[data-tour="more.period"]')]),
  sheet("more-budget-period-switch", "/more", [
    css('[data-tour="more.period"]'),
    // Any tab but the running mode's shows the confirm step; nothing saves.
    { css: { month: '[data-tour="period.days"]', days: '[data-tour="period.term"]', term: '[data-tour="period.month"]' } },
  ]),
  sheet("more-budget-period-new", "/more", [css('[data-tour="more.period"]')], { user: "new" }),
  sheet("more-budget-period-lapsed", "/more", [css('[data-tour="more.period"]')], {
    user: "lapsed",
    modes: ["days"],
  }),
  sheet("more-savings", "/more", [css('[data-tour="more.savings"]')]),
  sheet("more-accounts", "/more", [css('[data-tour="more.accounts"]')], { modes: MONTH }),
  sheet("more-accounts-add", "/more", [css('[data-tour="more.accounts"]'), text("Add an Account")], {
    modes: MONTH,
  }),
  sheet("more-accounts-remove", "/more", [css('[data-tour="more.accounts"]'), css('button[aria-label^="Remove "]')], {
    modes: MONTH,
  }),
  sheet("more-categories", "/more", [css('[data-tour="more.categories"]')], { modes: MONTH }),
  sheet("more-recurring", "/more", [css('[data-tour="more.recurring"]')], { modes: MONTH }),
  sheet("more-recurring-new", "/more", [css('[data-tour="more.recurring"]'), text("New Repeating Entry")], {
    modes: MONTH,
  }),
  sheet(
    "more-recurring-day",
    "/more",
    [css('[data-tour="more.recurring"]'), text("New Repeating Entry"), css('[aria-label$="Choose day"]')],
    { modes: MONTH }
  ),
  sheet("more-notifications", "/more", [css('[data-tour="more.notifications"]')], { modes: MONTH }),
  // Added to the Home Screen: the switches, not the install instructions.
  sheet("more-notifications-installed", "/more", [css('[data-tour="more.notifications"]')], {
    modes: MONTH,
    userAgent: IOS_UA,
    installed: true,
  }),
  // A tour's card, over the page it is explaining.
  page("tour-card", "/more", { modes: MONTH, steps: [css('[data-tour="more.help"]'), text("Replay")] }),
  sheet("more-app-icon", "/more", [text("App Icon")], { modes: MONTH, userAgent: IOS_UA }),
  sheet("more-tours", "/more", [css('[data-tour="more.help"]')], { modes: MONTH }),
  sheet("more-delete-account", "/more", [text("Delete Account")], { modes: MONTH }),
];
