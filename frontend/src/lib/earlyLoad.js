import { getToken, onWrite, tokenUserId } from "@/api/client";
import { fetchHomeStats, fetchPeriod, fetchStreak } from "@/api/endpoints";
import { localToday } from "@/lib/utils";

/**
 * Home's first requests, started when the app starts (ticket 59, P1).
 *
 * Each of these used to wait for something that has nothing to do with it:
 * the period for the account, the figures and the streak for the page chunk and
 * for the period, in turn, four round trips before the screen had its content.
 * None of them needs anything but the token, so they start together, alongside
 * `/auth/me` and the Home chunk, and the screens that own them pick the answer
 * up when they mount.
 *
 * What comes back is exactly what the request would have returned, failure
 * included: whoever takes a promise handles its 401, 429 or outage the way it
 * handled its own request, so no state changes meaning. A 401 still signs out
 * in the request layer, whoever is waiting.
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

// Whose answers these are: the account when the token names one (a refreshed
// token is still the same account), else the token itself.
const whose = () => tokenUserId() ?? getToken();

// What was asked about is only true until the app changes it, so a write of any
// kind (a first entry, a new period) drops what nobody has taken yet.
onWrite(() => {
  started = new Map();
});

/** Start the requests, if this is a signed-in visit to Home. */
export function startEarlyLoad(pathname = window.location.pathname) {
  started = new Map();
  if (pathname !== "/" || !getToken()) return;
  const today = localToday();
  const at = Date.now();
  const owner = whose();
  for (const [name, fetcher] of STARTS) {
    const promise = fetcher(today);
    // Nobody may ever take it (a new user never mounts the streak): a failure
    // then is not an unhandled one. Whoever does take it still sees it reject.
    promise.catch(() => {});
    started.set(name, { promise, at, owner, today });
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
  return entry.promise;
}
