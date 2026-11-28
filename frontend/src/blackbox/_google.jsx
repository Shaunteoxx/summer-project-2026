// Mounts the app the way main.jsx does — BrowserRouter on the real address bar,
// StrictMode optional — with only `fetch` and the OAuth navigation replaced, so
// the API client's own handling of 401 and 429 is what runs.
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { vi } from "vitest";
import App from "@/App.jsx";
import { AuthProvider } from "@/hooks/useAuth.jsx";
import { BudgetPeriodProvider } from "@/hooks/useBudgetPeriod.jsx";
import { AccountsProvider } from "@/hooks/useAccounts.jsx";
import { RecurringProvider } from "@/hooks/useRecurring.jsx";
import { CategoriesProvider } from "@/hooks/useCategories.jsx";
import { ThemeProvider } from "@/hooks/useTheme.jsx";
import { ToastProvider } from "@/hooks/useToast.jsx";
import { TourProvider } from "@/tour/TourProvider.jsx";
import { makeServer } from "./_fakeServer.js";

export const TOKEN_KEY = "bnm_token";

const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function jwt(id) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ id, iat: now, exp: now + 7 * 86400 })}.sig-${id}`;
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// `me` is what GET /api/auth/me does: undefined answers normally, a number is
// that status, "offline" never reaches the server, "hang" never answers.
export function fakeNetwork({ me } = {}) {
  const { api } = makeServer({ today: "2026-03-10" });
  const requests = [];
  const answers = {
    "/auth/me": api.fetchMe, "/auth/home": api.fetchHomeStats, "/streak": api.fetchStreak, "/period": api.fetchPeriod,
    "/transactions": () => api.fetchTransactions(), "/accounts": api.fetchAccountTotals, "/transfers": api.fetchTransfers,
    "/push/key": api.fetchPushKey,
  };
  const net = { requests, me };
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    const path = new URL(String(url), "http://localhost").pathname.replace(/^\/api/, "");
    const auth = new Headers(options.headers).get("authorization");
    requests.push({ path, auth });
    if (path === "/auth/me") {
      if (net.me === "hang") return new Promise(() => {});
      if (net.me === "offline") throw new TypeError("Failed to fetch");
      if (net.me === 401) return json(401, { message: "Invalid token" });
      if (net.me === 429) return json(429, { message: "Too many requests, please try again later." });
      if (typeof net.me === "number") return json(net.me, { message: "Something broke" });
    }
    if (path === "/auth/refresh") return json(200, { token: localStorage.getItem(TOKEN_KEY) });
    return json(200, answers[path] ? await answers[path]() : {});
  }));
  return net;
}

// Stands in for the browser leaving for Google; records where it was sent.
export function captureNavigation() {
  const real = window.location;
  const visited = [];
  vi.stubGlobal("location", {
    // Live, because the router reads the address from here too.
    get origin() { return real.origin; },
    get protocol() { return real.protocol; },
    get host() { return real.host; },
    get hostname() { return real.hostname; },
    get pathname() { return real.pathname; },
    get search() { return real.search; },
    get hash() { return real.hash; },
    get href() { return real.href; },
    set href(url) { visited.push(url); },
    assign: (url) => visited.push(url),
    replace: (url) => visited.push(url),
  });
  return visited;
}

const roots = [];
export function closeApp() {
  while (roots.length) {
    const { root, node } = roots.pop();
    root.unmount();
    node.remove();
  }
}

// Not Testing Library's render: that flushes effects inside act(), which never
// returns if an effect keeps updating. A browser runs them one task at a time.
export function openApp(url, { strict = false } = {}) {
  if (!window.matchMedia) {
    window.matchMedia = (query) => ({ matches: /reduce/.test(query), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false });
  }
  window.scrollTo = () => {};
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  if (!window.IntersectionObserver) window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.history.replaceState(null, "", url);
  const Mode = strict ? React.StrictMode : React.Fragment;
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  const node = document.body.appendChild(document.createElement("div"));
  const root = createRoot(node);
  roots.push({ root, node });
  root.render(
    <Mode>
      <MotionConfig reducedMotion="always">
        <ThemeProvider>
          <ToastProvider>
            <BrowserRouter>
              <AuthProvider>
                <BudgetPeriodProvider>
                  <CategoriesProvider>
                    <AccountsProvider>
                      <RecurringProvider>
                        <TourProvider>
                          <App />
                        </TourProvider>
                      </RecurringProvider>
                    </AccountsProvider>
                  </CategoriesProvider>
                </BudgetPeriodProvider>
              </AuthProvider>
            </BrowserRouter>
          </ToastProvider>
        </ThemeProvider>
      </MotionConfig>
    </Mode>
  );
}
