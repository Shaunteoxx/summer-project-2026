// Ticket 49: signing out turns push off in this browser, but a push service
// that never answers must not hold the sign-out up.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const endSession = vi.hoisted(() => vi.fn());
vi.mock("@/api/endpoints", () => ({
  endSession,
  fetchMe: vi.fn(async () => ({ username: "shaun" })),
  refreshSession: vi.fn(),
}));

import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { getToken, setToken } from "@/api/client";

// A browser with push on, whose subscription answers `unsubscribe` as given.
function browserWithPush(unsubscribe) {
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: async () => ({
        pushManager: { getSubscription: async () => ({ unsubscribe }) },
      }),
    },
  });
  vi.stubGlobal("PushManager", function PushManager() {});
  vi.stubGlobal("Notification", function Notification() {});
}

const realLocation = window.location;
beforeEach(() => {
  endSession.mockReset().mockResolvedValue();
  setToken("a-token");
  delete window.location;
  window.location = { href: "/more" };
});
afterEach(() => {
  window.location = realLocation;
  delete navigator.serviceWorker;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const signOut = async (waitMs) => {
  const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
  await act(async () => {});
  vi.useFakeTimers();
  let done = false;
  await act(async () => {
    result.current.logout().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(waitMs);
  });
  return done;
};

describe("Log Out", () => {
  it("finishes within a few seconds when the push service never answers", async () => {
    browserWithPush(() => new Promise(() => {}));
    expect(await signOut(5000)).toBe(true);
    expect(endSession).toHaveBeenCalled();
    expect(getToken()).toBeNull();
    expect(window.location.href).toBe("/login");
  });

  it("turns push off here, then ends the session that holds this account's devices", async () => {
    const unsubscribe = vi.fn(async () => true);
    browserWithPush(unsubscribe);
    expect(await signOut(0)).toBe(true);
    expect(unsubscribe).toHaveBeenCalled();
    expect(unsubscribe.mock.invocationCallOrder[0]).toBeLessThan(
      endSession.mock.invocationCallOrder[0]
    );
    expect(getToken()).toBeNull();
  });
});
