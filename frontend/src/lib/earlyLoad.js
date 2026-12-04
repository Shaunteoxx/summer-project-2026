import { getToken, onWrite, receive, tokenOwner } from "@/api/client";
import { fetchHomeStats, fetchPeriod, fetchStreak } from "@/api/endpoints";
import { localToday } from "@/lib/utils";

/**
 * Home's first requests, started before the screens that want them (ticket 59,
 * P1).
 *
 * Each of these used to wait for something that has nothing to do with it:
 * the period for the account, the figures and the streak for the page chunk and
 * for the period, in turn, four round trips before the screen had its content.
 * None of them needs anything but the token, so a script in index.html sends
 * them as the page loads, before the bundle arrives (ADR 0041), and the screens
 * that own them pick the answer up when they mount. Where the page sent none,
 * they start with the app.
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

let started = new Map();

// Whose answers these are.
const whose = () => tokenOwner(getToken());

// An answer from the page that the app has to ask for again.
const AGAIN = Symbol("again");

function readPageAnswer(answer, token) {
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
export function startEarlyLoad(pathname = window.location.pathname) {
  started = new Map();
  const page = window.__bnmEarly;
  delete window.__bnmEarly;
  if (pathname !== "/" || !getToken()) return;
  const today = page?.today ?? localToday();
  const at = page?.at ?? Date.now();
  const owner = page ? tokenOwner(page.token) : whose();
  for (const [name, fetcher] of STARTS) {
    const promise = page
      ? page.answers[name].then((answer) => readPageAnswer(answer, page.token))
      : fetcher(today);
    // Nobody may ever take it (a new user never mounts the streak): a failure
    // then is not an unhandled one. Whoever does take it still sees it reject.
    promise.catch(() => {});
    started.set(name, { promise, fetcher, at, owner, today });
  }
}

/**
 * The request started early for `name`, once, or null: nothing was started, it
 * has been taken, or it has waited too long, or the account, the day or the
 * data it was asked about has changed since (sign-out, a 401, someone else
 * signing in without a reload, midnight, a write).
 */
export function takeEarly(name) {
  const entry = started.get(name);
  started.delete(name);
  if (!entry || Date.now() - entry.at > TTL_MS) return null;
  if (entry.owner !== whose() || entry.today !== localToday()) {
    started = new Map();
    return null;
  }
  return entry.promise.then((value) => (value === AGAIN ? entry.fetcher(entry.today) : value));
}
