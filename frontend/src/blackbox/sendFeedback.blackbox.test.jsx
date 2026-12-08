// Ticket 04: Send Feedback on More, read from outside. The real app is mounted
// with only the network and the clock replaced; each check is what the row's
// link hands the phone's email app (spec, *Send Feedback*, stories 13-15, 20).
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer } from "./_fakeServer.js";
import { renderAt, setDeviceDate, settle } from "./_app.jsx";

vi.setConfig({ testTimeout: 20000 });
configure({ asyncUtilTimeout: 5000 });

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const realUserAgent = navigator.userAgent;
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: realUserAgent });
  delete navigator.standalone;
});

const onDevice = (userAgent, { installed = false } = {}) => {
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: userAgent });
  if (installed) Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
};

const openMore = async ({ me = {} } = {}) => {
  setDeviceDate("2026-12-08");
  renderAt("/more", makeServer({ today: "2026-12-08", mode: "month", me }));
  await settle(900);
};

/** The row's mailto: link, split the way an email app reads it. */
const feedbackMail = () => {
  const link = screen.getByRole("link", { name: /Send Feedback/ });
  const href = link.getAttribute("href");
  expect(href.startsWith("mailto:")).toBe(true);
  const [address, query] = href.slice("mailto:".length).split("?");
  // mailto wants %20 for a space; a "+" would reach the email app as a "+".
  expect(query).not.toMatch(/\+/);
  const params = new URLSearchParams(query);
  return { address, subject: params.get("subject"), body: params.get("body"), params };
};

describe("Send Feedback on More", () => {
  it("is addressed to support with the subject, and the body holds the version and the device above a blank line", async () => {
    onDevice(MAC_UA);
    await openMore();
    const mail = feedbackMail();
    expect(mail.address).toBe("brokenomore.app@gmail.com");
    expect(mail.subject).toBe("Broke No More feedback");
    const lines = mail.body.split("\n");
    expect(lines[0]).toMatch(/^App version: \d+\.\d+\.\d+\S*/);
    expect(lines[1]).toBe("Device: Desktop, in a browser");
    expect(lines.slice(2)).toEqual(["", ""]);
    // Nothing else rides along: no cc, no bcc, no other field.
    expect([...mail.params.keys()].sort()).toEqual(["body", "subject"]);
  });

  it("says iPhone and installed inside the Home Screen app", async () => {
    onDevice(IPHONE_UA, { installed: true });
    await openMore();
    expect(feedbackMail().body.split("\n")[1]).toBe("Device: iPhone, installed app");
  });

  it("says iPhone in a browser before it's on the Home Screen", async () => {
    onDevice(IPHONE_UA);
    await openMore();
    expect(feedbackMail().body.split("\n")[1]).toBe("Device: iPhone, in a browser");
  });

  it("says Android on an Android phone", async () => {
    onDevice(ANDROID_UA);
    await openMore();
    expect(feedbackMail().body.split("\n")[1]).toBe("Device: Android, in a browser");
  });

  it("carries nothing personal: not the name or email on the account", async () => {
    onDevice(MAC_UA);
    await openMore({ me: { name: "Tan Wei Ling", email: "weiling@example.com" } });
    const href = decodeURIComponent(screen.getByRole("link", { name: /Send Feedback/ }).getAttribute("href"));
    expect(href).not.toMatch(/Tan Wei Ling|weiling@example\.com/);
  });

  it("a demo sees the same row with the same link", async () => {
    onDevice(MAC_UA);
    await openMore({ me: { isDemo: true } });
    const mail = feedbackMail();
    expect(mail.address).toBe("brokenomore.app@gmail.com");
    expect(mail.subject).toBe("Broke No More feedback");
  });
});
