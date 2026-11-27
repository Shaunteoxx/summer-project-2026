// Black-box tests for Google sign-in and /auth/callback. Expectations come from
// the README (Features, API Overview), ticket 26 (the nonce), ticket 07 (only a
// 401 ends a session) and design/COPY_CONVENTIONS.md. Only `fetch` and the
// browser leaving for Google are replaced (see _google.jsx), and no test knows
// where the app keeps the nonce: it is read off the sign-in URL.
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { openApp, closeApp, fakeNetwork, captureNavigation, jwt, TOKEN_KEY } from "./_google.jsx";

afterEach(() => {
  closeApp();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const settle = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms));
const token = () => localStorage.getItem(TOKEN_KEY);
const path = () => window.location.pathname;
const button = (name) => screen.queryByRole("button", { name });
const googleButton = () => screen.findByRole("button", { name: "Continue with Google" }, { timeout: 4000 });
const OLD = jwt("old");

// Taps Continue with Google and returns where the browser was sent. The app is
// then closed, as leaving for Google closes it; sessionStorage survives.
async function startSignIn() {
  fakeNetwork();
  const visited = captureNavigation();
  openApp("/login");
  (await googleButton()).click();
  closeApp();
  vi.unstubAllGlobals();
  expect(visited).toHaveLength(1);
  const url = new URL(visited[0], "http://localhost");
  return { url, nonce: url.searchParams.get("nonce") };
}

// Comes back to the app the way the API redirects it.
async function comeBack(url, { me, strict } = {}) {
  const net = fakeNetwork({ me });
  openApp(url, { strict });
  await settle();
  return net;
}
const callback = (fields) => `/auth/callback#${new URLSearchParams(fields)}`;

// A sign-in this browser started, answered by the API.
async function signIn(options) {
  const { nonce } = await startSignIn();
  const fresh = jwt("new");
  const net = await comeBack(callback({ token: fresh, nonce }), options);
  return { net, nonce, fresh };
}

const signedOutOnLogin = async () => {
  expect(await googleButton()).toBeInTheDocument();
  expect(path()).toBe("/login");
  expect(token()).toBeNull();
};

describe("starting Google sign-in", () => {
  it("goes to the API's Google route with a nonce this browser remembers", async () => {
    const { url, nonce } = await startSignIn();
    expect(url.pathname).toBe("/api/auth/google");
    expect(nonce).toMatch(/\S{16,}/);
    expect(Object.values({ ...sessionStorage })).toContain(nonce);
    expect(token()).toBeNull();
  });

  it("uses a new nonce for each attempt", async () => {
    const first = await startSignIn();
    const second = await startSignIn();
    expect(second.nonce).not.toBe(first.nonce);
  });
});

describe("the callback with a valid result", () => {
  it("signs in with the token and lands on Home", async () => {
    const { net, fresh } = await signIn();
    expect(await screen.findByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(path()).toBe("/");
    expect(token()).toBe(fresh);
    expect(net.requests.find((r) => r.path === "/auth/me").auth).toBe(`Bearer ${fresh}`);
  });

  it("leaves neither the token nor the nonce in the address bar or session storage", async () => {
    const { nonce, fresh } = await signIn();
    expect(window.location.href).not.toContain(fresh);
    expect(window.location.href).not.toContain(nonce);
    expect(Object.values({ ...sessionStorage })).not.toContain(nonce);
  });

  it("signs in the same way under StrictMode, as the dev server runs it", async () => {
    const { fresh } = await signIn({ strict: true });
    expect(await screen.findByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(token()).toBe(fresh);
  });

  it("replaces a session that was already there", async () => {
    localStorage.setItem(TOKEN_KEY, OLD);
    const { nonce } = await startSignInSignedIn();
    const fresh = jwt("new");
    await comeBack(callback({ token: fresh, nonce }));
    expect(token()).toBe(fresh);
    expect(path()).toBe("/");
  });

  it("does not work a second time", async () => {
    const { nonce, fresh } = await signIn();
    closeApp();
    localStorage.clear();
    await comeBack(callback({ token: fresh, nonce }));
    await signedOutOnLogin();
  });
});

// A signed-in app has no Google button to tap, so the attempt is started while
// signed out and the old session put back before the redirect returns.
async function startSignInSignedIn() {
  const old = token();
  localStorage.clear();
  const started = await startSignIn();
  localStorage.setItem(TOKEN_KEY, old);
  return started;
}

// Each is a link this browser must not accept. `nonce` is the real one.
const REFUSED = [
  ["a wrong nonce", (t) => callback({ token: t, nonce: "0".repeat(32) })],
  ["no nonce", (t) => callback({ token: t })],
  ["a blank nonce", (t) => callback({ token: t, nonce: "" })],
  ["the token in the query string", (t, nonce) => `/auth/callback?token=${t}&nonce=${nonce}`],
  ["no token", (t, nonce) => callback({ nonce })],
  ["a blank token", (t, nonce) => callback({ token: "", nonce })],
  ["nothing at all", () => "/auth/callback"],
];

describe("the callback with a missing or bad result", () => {
  it.each(REFUSED)("%s: stores nothing and lands on the sign-in screen", async (_, link) => {
    const { nonce } = await startSignIn();
    const net = await comeBack(link(jwt("new"), nonce));
    await signedOutOnLogin();
    expect(net.requests.filter((r) => r.auth)).toEqual([]);
  });

  it.each(REFUSED)("%s: leaves a session that was already there alone", async (_, link) => {
    localStorage.setItem(TOKEN_KEY, OLD);
    const { nonce } = await startSignInSignedIn();
    const net = await comeBack(link(jwt("new"), nonce));
    expect(token()).toBe(OLD);
    expect(net.requests.map((r) => r.auth)).not.toContain(`Bearer ${jwt("new")}`);
    // /login forwards a signed-in user on to Home.
    expect(path()).toBe("/");
  });

  it("refuses a link in a browser that never started sign-in", async () => {
    await comeBack(callback({ token: jwt("new"), nonce: "0".repeat(32) }));
    await signedOutOnLogin();
  });

  it("a token the API rejects with a 401 is dropped", async () => {
    await signIn({ me: 401 });
    await signedOutOnLogin();
  });
});

describe("while the sign-in is loading", () => {
  it("shows a loading state, not the sign-in screen, and keeps the token", async () => {
    const { fresh } = await signIn({ me: "hang" });
    expect(screen.getByRole("status")).toHaveTextContent("Working out your budget…");
    expect(button("Continue with Google")).not.toBeInTheDocument();
    expect(token()).toBe(fresh);
  });
});

describe("when the account cannot be fetched after signing in (only a 401 ends a session)", () => {
  it.each([
    ["a server error", 500, "Can't Reach the Server"],
    ["no connection", "offline", "Can't Reach the Server"],
    ["a rate limit", 429, "Server Busy"],
  ])("%s: stays signed in, says so, and Try Again recovers", async (_, me, heading) => {
    const { net, fresh } = await signIn({ me });
    expect(screen.getByText(heading)).toBeInTheDocument();
    expect(document.body).toHaveTextContent("You're still signed in.");
    expect(button("Continue with Google")).not.toBeInTheDocument();
    expect(token()).toBe(fresh);

    net.me = undefined;
    button("Try Again").click();
    expect(await screen.findByText("Welcome, shaunteo")).toBeInTheDocument();
    expect(token()).toBe(fresh);
  });
});

describe("a cancelled or failed Google sign-in", () => {
  const MESSAGE = "Google sign-in could not be completed. Please try again.";

  // The bug below logs React's "Maximum update depth" on every pass.
  const cancel = async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await comeBack("/login?error=oauth");
  };

  it("lands on the sign-in screen, signed out, and says what happened", async () => {
    await cancel();
    expect((await screen.findAllByText(MESSAGE)).length).toBeGreaterThan(0);
    await signedOutOnLogin();
    expect(window.location.search).toBe("");
  });

  it("says nothing on an ordinary visit to the sign-in screen", async () => {
    await comeBack("/login");
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });

  // known bug, see drafts/t16/01-oauth-error-toast-loops-forever.md
  it.fails("says it once", async () => {
    await cancel();
    await waitFor(() => expect(screen.getAllByText(MESSAGE).length).toBeGreaterThan(0));
    expect(screen.getAllByText(MESSAGE)).toHaveLength(1);
  });
});
