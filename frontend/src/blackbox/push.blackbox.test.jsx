// Black-box tests for the push settings under More → Notifications, with the
// browser's push service stubbed at the boundary (see _push.js). Expectations
// come from the README (Notifications, the push API, Troubleshooting),
// design/COPY_CONVENTIONS.md and ADR 0006.
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, fireEvent, waitFor, within, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer } from "./_fakeServer.js";
import { renderAt, setDeviceDate, settle as appSettles } from "./_app.jsx";
import { installPush, removePush, ENDPOINT, PUBLIC_KEY } from "./_push.js";

const realUserAgent = navigator.userAgent;
afterEach(() => {
  vi.useRealTimers();
  removePush();
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: realUserAgent });
});

// Room for a busy machine; neither changes what any test expects.
vi.setConfig({ testTimeout: 20000 });
configure({ asyncUtilTimeout: 5000 });
const settle = (quiet = 200) => appSettles(quiet);
const never = () => new Promise(() => {});
const refusal = (status, message) => async () => {
  throw Object.assign(new Error("Request failed"), { response: status ? { status, data: { message } } : undefined });
};
const BOTH = { morningBudget: true, dailyReminder: true };
const MORNING_ONLY = { morningBudget: true, dailyReminder: false };
const chosen = (types) => ({ fetchPushSubscription: { types } });

// Opens /more. `push: null` is a browser with no push support.
async function openMore({ push = {}, overrides = {}, me } = {}) {
  const device = push && installPush(push);
  setDeviceDate("2026-03-10");
  const server = makeServer({ today: "2026-03-10", me, overrides: { fetchPushKey: { publicKey: PUBLIC_KEY }, ...overrides } });
  renderAt("/more", server);
  await settle();
  return { server, device };
}
// A device that already has notifications turned on.
const openSubscribed = (types, overrides = {}) =>
  openMore({ push: { permission: "granted", subscribed: true }, overrides: { ...chosen(types), ...overrides } });

const row = () => screen.queryByRole("button", { name: /^Notifications/ });
async function openSheet() {
  fireEvent.click(row());
  return screen.findByRole("dialog");
}
const morning = () => screen.getByRole("switch", { name: /Morning Budget · 8am/ });
const evening = () => screen.getByRole("switch", { name: /Evening Reminder · 9pm/ });
const tap = async (element) => { fireEvent.click(element); await settle(); };
const toast = (text) => screen.findByText(text);

describe("whether the setting is offered", () => {
  it("is offered, as Off, where push works and nothing is on", async () => {
    await openMore();
    expect(row()).toHaveTextContent("NotificationsOff");
  });

  it("is not offered in a browser without push", async () => {
    const { server } = await openMore({ push: null });
    expect(screen.getByRole("button", { name: "Log Out" })).toBeInTheDocument();
    expect(row()).not.toBeInTheDocument();
    expect(server.api.savePushSubscription).not.toHaveBeenCalled();
  });

  it("is not offered when the server has no VAPID keys", async () => {
    await openMore({ overrides: { fetchPushKey: { publicKey: null } } });
    expect(row()).not.toBeInTheDocument();
  });

  it("is not offered while the key is still loading", async () => {
    await openMore({ overrides: { fetchPushKey: never } });
    expect(row()).not.toBeInTheDocument();
  });

  it("is not offered when the key request fails, and the rest of More still works", async () => {
    await openMore({ overrides: { fetchPushKey: refusal(500) } });
    expect(row()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log Out" })).toBeInTheDocument();
  });

  it("is not offered to a demo, which the API refuses", async () => {
    await openMore({ me: { isDemo: true } });
    expect(row()).not.toBeInTheDocument();
  });

  it("on an iPhone not yet on the Home Screen, says to add it first", async () => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
    await openMore({ push: null });
    expect(row()).toHaveTextContent("Add to Home Screen to turn on");
    const sheet = await openSheet();
    expect(sheet.querySelector("p").textContent).toBe(
      "iPhone only notifies Home Screen apps. Add Broke No More there, open it, and turn these on in More."
    );
    expect(within(sheet).queryByRole("switch")).not.toBeInTheDocument();
  });
});

describe("permission", () => {
  it("already denied: says it is blocked, and neither switch can be turned on", async () => {
    const { server, device } = await openMore({ push: { permission: "denied" } });
    expect(row()).toHaveTextContent("Blocked in browser settings");
    const sheet = await openSheet();
    expect(sheet).toHaveTextContent("Notifications are blocked for this app.");
    expect(morning()).toBeDisabled();
    expect(evening()).toBeDisabled();
    await tap(morning());
    expect(device.requestPermission).not.toHaveBeenCalled();
    expect(server.api.savePushSubscription).not.toHaveBeenCalled();
  });

  it("refused at the prompt: nothing is saved and the screen says it is blocked", async () => {
    const { server, device } = await openMore({ push: { answer: "denied" } });
    await openSheet();
    await tap(morning());
    expect(device.requestPermission).toHaveBeenCalledTimes(1);
    expect(server.api.savePushSubscription).not.toHaveBeenCalled();
    expect(morning()).not.toBeChecked();
    expect(row()).toHaveTextContent("Blocked in browser settings");
  });

  it("prompt dismissed: nothing is saved and the switch stays off", async () => {
    const { server } = await openMore({ push: { answer: "default" } });
    await openSheet();
    await tap(morning());
    expect(server.api.savePushSubscription).not.toHaveBeenCalled();
    expect(morning()).not.toBeChecked();
    expect(row()).toHaveTextContent("NotificationsOff");
  });

  it("granted: subscribes this device and saves only the choice tapped", async () => {
    const { server, device } = await openMore();
    await openSheet();
    expect(device.requestPermission).not.toHaveBeenCalled();
    await tap(morning());
    expect(device.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(server.api.savePushSubscription).toHaveBeenCalledTimes(1);
    expect(server.api.savePushSubscription.mock.calls[0][0]).toMatchObject({
      endpoint: ENDPOINT, keys: { p256dh: "p256dh-key", auth: "auth-key" }, types: MORNING_ONLY,
    });
    expect(morning()).toBeChecked();
    expect(evening()).not.toBeChecked();
    expect(row()).toHaveTextContent("Morning · 8am");
  });
});

describe("this device's choices", () => {
  it("are looked up by this device's endpoint and shown", async () => {
    const { server } = await openSubscribed(BOTH);
    expect(server.api.fetchPushSubscription).toHaveBeenCalledWith(ENDPOINT);
    expect(row()).toHaveTextContent("Morning and evening");
    await openSheet();
    expect(morning()).toBeChecked();
    expect(evening()).toBeChecked();
  });

  it("a device the server does not know reads Off", async () => {
    await openMore({ push: { permission: "granted", subscribed: true } });
    expect(row()).toHaveTextContent("NotificationsOff");
  });

  it("turning one off keeps the other", async () => {
    const { server, device } = await openSubscribed(BOTH);
    await openSheet();
    await tap(morning());
    expect(server.api.savePushSubscription.mock.calls[0][0]).toMatchObject({ endpoint: ENDPOINT, types: { morningBudget: false, dailyReminder: true } });
    expect(server.api.removePushSubscription).not.toHaveBeenCalled();
    expect(device.handle.unsubscribe).not.toHaveBeenCalled();
    expect(row()).toHaveTextContent("Evening · 9pm");
  });

  it("turning the last one off forgets the device on both sides", async () => {
    const { server, device } = await openSubscribed(MORNING_ONLY);
    await openSheet();
    await tap(morning());
    expect(server.api.removePushSubscription.mock.calls[0][0]).toEqual({ endpoint: ENDPOINT });
    expect(device.handle.unsubscribe).toHaveBeenCalled();
    expect(morning()).not.toBeChecked();
    expect(row()).toHaveTextContent("NotificationsOff");
  });

  it("neither switch can be tapped while a change is being saved", async () => {
    const { server } = await openMore({ overrides: { savePushSubscription: never } });
    await openSheet();
    await tap(morning());
    expect(morning()).toBeDisabled();
    expect(evening()).toBeDisabled();
    await tap(evening());
    expect(server.api.savePushSubscription).toHaveBeenCalledTimes(1);
  });
});

describe("choices not loaded yet, or failed to load", () => {
  it("does not call notifications Off while this device's choices are still loading", async () => {
    await openSubscribed(BOTH, { fetchPushSubscription: never });
    expect(row()?.textContent).not.toBe("NotificationsOff");
  });

  it("does not call notifications Off when this device's choices failed to load", async () => {
    await openSubscribed(BOTH, { fetchPushSubscription: refusal(500) });
    expect(row()?.textContent).not.toBe("NotificationsOff");
  });

  it("turning the morning budget on after a failed load does not turn the evening reminder off", async () => {
    // The server holds both choices for this device; only reading them failed.
    const { server } = await openSubscribed(BOTH, { fetchPushSubscription: refusal(500) });
    await openSheet();
    await tap(morning());
    for (const [body] of server.api.savePushSubscription.mock.calls) {
      expect(body.types.dailyReminder).toBe(true);
    }
  });
  it("neither switch can be tapped while loading", async () => {
    const { server, device } = await openSubscribed(BOTH, { fetchPushSubscription: never });
    expect(row()).toHaveTextContent("Loading");
    await openSheet();
    expect(morning()).toBeDisabled();
    expect(evening()).toBeDisabled();
    await tap(morning());
    expect(device.requestPermission).not.toHaveBeenCalled();
    expect(server.api.savePushSubscription).not.toHaveBeenCalled();
  });

  it.each([["a server error", refusal(500)], ["no network", refusal(0)], ["a rate limit", refusal(429, "Too many requests")]])(
    "after %s says it couldn't load, stays signed in, and Try Again shows the choices",
    async (_, fails) => {
      let failing = true;
      await openSubscribed(BOTH, { fetchPushSubscription: async () => (failing ? fails() : { types: BOTH }) });
      expect(row()).toHaveTextContent("Couldn't load");
      const sheet = await openSheet();
      expect(sheet).toHaveTextContent("Couldn't Load Notifications");
      expect(morning()).toBeDisabled();
      expect(evening()).toBeDisabled();
      failing = false;
      await tap(within(sheet).getByRole("button", { name: "Try Again" }));
      expect(sheet).not.toHaveTextContent("Couldn't Load");
      expect(morning()).toBeChecked();
      expect(evening()).toBeChecked();
      expect(row()).toHaveTextContent("Morning and evening");
    },
  );

  it("a rate-limited load says the server is busy, not to check the connection", async () => {
    await openSubscribed(BOTH, { fetchPushSubscription: refusal(429, "Too many requests") });
    const sheet = await openSheet();
    expect(sheet).toHaveTextContent("The server is busy. Try again in a moment.");
    expect(sheet).not.toHaveTextContent("Check your connection");
  });

  it("a 404 is a real Off, and the switches work", async () => {
    const { server } = await openMore({ push: { permission: "granted", subscribed: true } });
    const sheet = await openSheet();
    expect(sheet).not.toHaveTextContent("Couldn't Load");
    await tap(morning());
    expect(server.api.savePushSubscription.mock.calls[0][0]).toMatchObject({ types: MORNING_ONLY });
  });
});

describe("a change the server does not accept", () => {
  // A refusal with a reason shows the server's own message; the fallback is for
  // a request that never landed or came back without one.
  const cases = [
    ["a server error", refusal(500), /^Couldn't turn on Morning Budget\./],
    ["no network", refusal(0), /^Couldn't turn on Morning Budget\./],
    ["a rate limit", refusal(429, "Too many requests"), "Too many requests"],
  ];

  it.each(cases)("turning on, %s: stays off, signed in, and says so", async (_, fails, says) => {
    const { device } = await openMore({ overrides: { savePushSubscription: fails } });
    await openSheet();
    await tap(morning());
    expect(await toast(says)).toBeInTheDocument();
    expect(morning()).not.toBeChecked();
    expect(row()).toHaveTextContent("NotificationsOff");
    expect(device.subscription).toBeNull();
  });

  it("turning one off fails: it stays on and says so", async () => {
    await openSubscribed(BOTH, { savePushSubscription: refusal(500) });
    await openSheet();
    await tap(morning());
    expect(await toast(/^Couldn't turn off Morning Budget\./)).toBeInTheDocument();
    expect(morning()).toBeChecked();
    expect(evening()).toBeChecked();
  });

  it("names the evening reminder when it is the one that fails", async () => {
    await openSubscribed(BOTH, { savePushSubscription: refusal(500) });
    await openSheet();
    await tap(evening());
    expect(await toast("Couldn't turn off Evening Reminder. Please try again.")).toBeInTheDocument();
  });

  it("turning one off is refused with a reason: shows it", async () => {
    await openSubscribed(BOTH, { savePushSubscription: refusal(429, "Too many requests") });
    await openSheet();
    await tap(morning());
    expect(await toast("Too many requests")).toBeInTheDocument();
    expect(morning()).toBeChecked();
  });

  it("turning the last one off fails: the device stays subscribed and the switch stays on", async () => {
    const { device } = await openSubscribed(MORNING_ONLY, { removePushSubscription: refusal(500) });
    await openSheet();
    await tap(morning());
    expect(await toast(/^Couldn't turn off Morning Budget\./)).toBeInTheDocument();
    expect(morning()).toBeChecked();
    expect(device.subscription).not.toBeNull();
  });
});

// design/COPY_CONVENTIONS.md: toasts end "Please try again.", and a refusal
// with a reason shows the server's own message.
describe("what the failure toasts say", () => {
  const failures = [
    ["turning on", () => openMore({ overrides: { savePushSubscription: refusal(0) } }), () => tap(morning())],
    ["turning off", () => openSubscribed(BOTH, { savePushSubscription: refusal(0) }), () => tap(morning())],
    ["sending a test", () => openSubscribed(BOTH, { sendTestPush: refusal(0) }), () => tap(screen.getByRole("button", { name: "Send a Test Notification" }))],
    ["changing the time zone", () => openSubscribed(BOTH, { updateProfile: refusal(0) }), async () => { fireEvent.change(screen.getByRole("combobox"), { target: { value: "Europe/London" } }); await settle(); }],
  ];

  it.each(failures)("%s: ends with 'Please try again.'", async (_, open, act) => {
    await open();
    await openSheet();
    await act();
    expect(await toast(/^Couldn't /)).toHaveTextContent(/Please try again\.$/);
  });

  const LIMIT = "Too many test notifications. Try again in an hour.";

  it("a refused test notification shows the server's reason", async () => {
    await openSubscribed(BOTH, { sendTestPush: refusal(429, LIMIT) });
    await openSheet();
    await tap(screen.getByRole("button", { name: "Send a Test Notification" }));
    expect(screen.getByText(LIMIT)).toBeInTheDocument();
  });

  it("a rate-limited test notification leaves the user signed in", async () => {
    await openSubscribed(BOTH, { sendTestPush: refusal(429, LIMIT) });
    await openSheet();
    await tap(screen.getByRole("button", { name: "Send a Test Notification" }));
    expect(screen.queryByRole("button", { name: "Continue with Google" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send a Test Notification" })).toBeEnabled();
  });
});

describe("test notification and time zone", () => {
  it("is offered only once something is on", async () => {
    await openMore();
    const sheet = await openSheet();
    expect(within(sheet).queryByRole("button", { name: "Send a Test Notification" })).not.toBeInTheDocument();
  });

  it("sends one and says it is on the way", async () => {
    const { server } = await openSubscribed(BOTH, { sendTestPush: { sent: 1 } });
    await openSheet();
    await tap(screen.getByRole("button", { name: "Send a Test Notification" }));
    expect(server.api.sendTestPush).toHaveBeenCalledTimes(1);
    expect(await toast("Test sent. It should arrive in a few seconds.")).toBeInTheDocument();
  });

  it("does not claim a test was sent when no device got it", async () => {
    await openSubscribed(BOTH, { sendTestPush: { sent: 0 } });
    await openSheet();
    await tap(screen.getByRole("button", { name: "Send a Test Notification" }));
    expect(screen.queryByText(/^Test sent/)).not.toBeInTheDocument();
    expect(await toast(/^No devices to send to\./)).toBeInTheDocument();
  });

  it("shows the account's time zone, and saves a change to it", async () => {
    const { server } = await openMore({ push: { permission: "granted", subscribed: true }, me: { timezone: "Europe/Paris" }, overrides: chosen(BOTH) });
    await openSheet();
    expect(screen.getByRole("combobox")).toHaveValue("Europe/Paris");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Europe/London" } });
    await waitFor(() => expect(server.api.updateProfile).toHaveBeenCalledWith({ timezone: "Europe/London" }));
  });
});

describe("logging out", () => {
  const logOut = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Log Out" }));
    await screen.findByRole("button", { name: "Continue with Google" });
  };

  it("unsubscribes this device", async () => {
    const { server, device } = await openSubscribed(BOTH);
    await logOut();
    expect(server.api.endSession).toHaveBeenCalled();
    await waitFor(() => expect(device.handle.unsubscribe).toHaveBeenCalled());
  });

  it("unsubscribes this device even when the server cannot be reached", async () => {
    const { device } = await openSubscribed(BOTH, { endSession: refusal(0) });
    await logOut();
    await waitFor(() => expect(device.handle.unsubscribe).toHaveBeenCalled());
  });
});

// ADR 0009: deleting an account turns push off here, as signing out does.
describe("deleting the account", () => {
  const deleteAccount = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete Account" }));
  };
  const signedOut = () => screen.findByRole("button", { name: "Continue with Google" }, { timeout: 6000 });
  const subscriptionLeft = async () =>
    (await navigator.serviceWorker.getRegistration()).pushManager.getSubscription();

  it("leaves this browser with no push subscription", async () => {
    const { server } = await openSubscribed(BOTH);
    await deleteAccount();
    await signedOut();
    expect(server.api.deleteAccount).toHaveBeenCalled();
    expect(await subscriptionLeft()).toBeNull();
  });

  it("keeps the subscription when the deletion fails", async () => {
    const { device } = await openSubscribed(BOTH, { deleteAccount: refusal(500) });
    await deleteAccount();
    expect(await toast(/^Couldn't delete account/)).toBeInTheDocument();
    expect(await subscriptionLeft()).toBe(device.handle);
  });

  it("deletes the account when unsubscribing fails", async () => {
    const { device } = await openSubscribed(BOTH);
    device.handle.unsubscribe.mockRejectedValue(new Error("push service down"));
    await deleteAccount();
    await signedOut();
    expect(localStorage.getItem("bnm_token")).toBe(null);
  });

  it("deletes the account when unsubscribing never answers", async () => {
    const { device } = await openSubscribed(BOTH);
    device.handle.unsubscribe.mockImplementation(never);
    await deleteAccount();
    await signedOut();
    expect(localStorage.getItem("bnm_token")).toBe(null);
  }, 15000);

  it.each([
    ["with no subscription", {}],
    ["without push support", null],
  ])("deletes the account in a browser %s", async (_, push) => {
    const { server } = await openMore({ push });
    await deleteAccount();
    await signedOut();
    expect(server.api.deleteAccount).toHaveBeenCalled();
    expect(localStorage.getItem("bnm_token")).toBe(null);
  });
});
