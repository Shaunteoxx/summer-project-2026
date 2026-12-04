import { getToken, onWrite, receive, tokenOwner } from "@/api/client";
import {
  fetchHomeStats,
  fetchMe,
  fetchPeriod,
  fetchStreak,
  fetchTransactions,
} from "@/api/endpoints";
import { localToday } from "@/lib/utils";

/**
 * Home's first requests, started before the screens that want them (ticket 59,
 * P1).
 *
 * Each of these used to wait for something that has nothing to do with it:
 * the period for the account, the figures and the streak for the page chunk and
 * for the period, in turn, four round trips before the screen had its content.
 * None of them needs anything but the token, so a script in index.html sends
 * them as the page loads, before the bundle arrives (ADR 0041), along with the
 * account and, once the period has answered, the recent list. The screens that
 * own them pick the answers up when they mount. Where the page sent none, the
 * period, figures and streak start with the app.
 *
 * An early answer that is no good (a rate limit, a server error, no network) is
 * thrown away and the request made again by whoever takes it, who then handles
 * its failure as its own. A 401 signs out at once, as in the request layer,
 * whether or not anyone is waiting.
 */
const TTL_MS = 15_000;
// Looked up when started, not when loaded, so a screen's test that mocks only
// some of the endpoints can still import whatever imports this.
const STARTS = [
  ["period", (today) => fetchPeriod(today)],
  ["homeStats", (today) => fetchHomeStats(today)],
  ["streak", (today) => fetchStreak(today)],
];
// The account is only taken over from the page: started here, it would be no
// sooner than the app's own.
const FROM_PAGE = [["me", () => fetchMe()], ...STARTS];
const never = new Promise(() => {});

let started = new Map();

// Whose answers these are.
const whose = () => tokenOwner(getToken());

// An answer from the page that the app has to ask for again.
const AGAIN = Symbol("again");

async function readPageAnswer(pending, token) {
  const answer = await pending;
  if (answer?.status >= 200 && answer.status < 300) return receive(answer.status, answer.text).data;
  // Signs out and throws, unless the token it refused is no longer the one held.
  if (answer?.status === 401 && getToken() === token) receive(answer.status, answer.text);
  return AGAIN;
}

// What was asked about is only true until the app changes it, so a write of any
// kind (a first entry, a new period) drops what nobody has taken yet.
onWrite(() => {
  started = new Map();
});

/**
 * Start the requests, if this is a signed-in visit to Home, taking over the ones
 * index.html has already sent.
 */
// Home is the one page the early requests are for.
export const isHome = (pathname = window.location.pathname) => pathname === "/";

export function startEarlyLoad(pathname = window.location.pathname) {
  started = new Map();
  const page = window.__bnmEarly;
  delete window.__bnmEarly;
  if (!isHome(pathname) || !getToken()) return;
  const today = page?.today ?? localToday();
  const at = page?.at ?? Date.now();
  const owner = page ? tokenOwner(page.token) : whose();
  for (const [name, fetcher] of page ? FROM_PAGE : STARTS) {
    const promise = page ? readPageAnswer(page.answers[name], page.token) : fetcher(today);
    // Nobody may ever take it (a new user never mounts the streak): a failure
    // then is not an unhandled one. Whoever does take it still sees it reject.
    promise.catch(() => {});
    started.set(name, { promise, fetcher: () => fetcher(today), at, owner, today });
  }
  // The recent list goes out once the page has the period's answer, which may be
  // after this, so it is looked up when taken.
  if (page) started.set("transactions", { page, at, owner, today });
}

// Still the same account's answer to today's question, and recent.
function usable(entry) {
  if (!entry || Date.now() - entry.at > TTL_MS) return false;
  if (entry.owner === whose() && entry.today === localToday()) return true;
  started = new Map();
  return false;
}

/**
 * The request started early for `name`, once, or null: nothing was started, it
 * has been taken, or it has waited too long, or the account, the day or the
 * data it was asked about has changed since (sign-out, a 401, someone else
 * signing in without a reload, midnight, a write).
 *
 * "transactions" also says which window it wants: `{ range, pending }`. A
 * screen still waiting for the period gets a promise that never settles, so it
 * doesn't ask for rows it would throw away; it asks again once it knows.
 */
export function takeEarly(name, want) {
  const entry = started.get(name);
  if (name === "transactions") return takeList(entry, want);
  started.delete(name);
  if (!usable(entry)) return null;
  return entry.promise.then((value) => (value === AGAIN ? entry.fetcher() : value));
}

function takeList(entry, { range, pending }) {
  if (!usable(entry)) return null;
  if (pending) return never;
  const sent = entry.page.list;
  if (!sent || sent.range?.start !== range?.start || sent.range?.end !== range?.end) return null;
  started.delete("transactions");
  return readPageAnswer(sent.answer, entry.page.token).then((value) =>
    value === AGAIN ? fetchTransactions(range) : value
  );
}
