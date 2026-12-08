// Ticket 03: the Privacy Policy and Terms of Use, read from outside. The real
// app is mounted with only the network and the clock replaced; each check is
// something a visitor or a user would read or tap (spec, *Legal pages*).
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, fireEvent, within, configure } from "@testing-library/react";

vi.mock("@/api/endpoints", async () => (await import("./_holder.js")).endpoints);
vi.mock("@/lib/utils", async (original) => {
  const { holder } = await import("./_holder.js");
  return { ...(await original()), localToday: () => holder.today };
});

import { makeServer } from "./_fakeServer.js";
import { renderAt, setDeviceDate, pageText, settle } from "./_app.jsx";

afterEach(() => { vi.useRealTimers(); });
vi.setConfig({ testTimeout: 20000 });
configure({ asyncUtilTimeout: 5000 });

const TODAY = "2026-12-08";
const open = async (route, { signedIn = true, me = {} } = {}) => {
  setDeviceDate(TODAY);
  const server = makeServer({ today: TODAY, mode: "month", me });
  renderAt(route, server, { signedIn });
  await settle(900);
  return server;
};

const SUPPORT = "brokenomore.app@gmail.com";
const PAGES = [
  { route: "/privacy", heading: "Privacy Policy" },
  { route: "/terms", heading: "Terms of Use" },
];
const tabBar = () => screen.queryByRole("link", { name: "Transactions" });

describe("signed out", () => {
  for (const { route, heading } of PAGES) {
    it(`${route} opens without a session and asks the API for nothing`, async () => {
      const server = await open(route, { signedIn: false });
      expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Continue with Google" })).not.toBeInTheDocument();
      expect(tabBar()).not.toBeInTheDocument();
      expect(server.api.fetchHomeStats).not.toHaveBeenCalled();
      expect(server.api.fetchTransactions).not.toHaveBeenCalled();
    });

    it(`${route} shows one "Last updated" date and the support address`, async () => {
      await open(route, { signedIn: false });
      expect(pageText().match(/Last updated/g)).toHaveLength(1);
      const mail = screen.getAllByRole("link", { name: SUPPORT });
      for (const link of mail) expect(link).toHaveAttribute("href", `mailto:${SUPPORT}`);
    });
  }

  it("the sign-in screen links to both pages, under the sign-in buttons", async () => {
    await open("/login", { signedIn: false });
    expect(pageText()).toMatch(/By signing in you agree to the Terms of Use and Privacy Policy/);
    expect(screen.getByRole("link", { name: "Terms of Use" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  it("Back from a legal page returns to the sign-in screen", async () => {
    await open("/login", { signedIn: false });
    fireEvent.click(screen.getByRole("link", { name: "Privacy Policy" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
  });

  it("Back on a legal page opened straight from a link goes to the sign-in screen", async () => {
    await open("/terms", { signedIn: false });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
  });
});

describe("signed in", () => {
  for (const { route, heading } of PAGES) {
    it(`${route} sits inside the normal app layout`, async () => {
      await open(route);
      expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      expect(tabBar()).toBeInTheDocument();
    });
  }

  it("More has Privacy Policy and Terms of Use rows that open the pages, and Back returns to More", async () => {
    await open("/more");
    for (const { heading } of PAGES) {
      fireEvent.click(screen.getByRole("button", { name: heading }));
      expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(await screen.findByRole("button", { name: "Log Out" })).toBeInTheDocument();
    }
  });

  it("Back on a legal page opened straight from a link goes to More", async () => {
    await open("/privacy");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("button", { name: "Log Out" })).toBeInTheDocument();
  });

  it("opened straight from a link while the session is still loading, it waits for the session instead of showing the signed-out page", async () => {
    setDeviceDate(TODAY);
    const server = makeServer({ today: TODAY, mode: "month" });
    const signedInMe = server.api.fetchMe.getMockImplementation();
    let finish;
    server.api.fetchMe.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(signedInMe()); }));
    renderAt("/privacy", server);
    expect(await screen.findByRole("status", { name: "Loading Broke No More" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "Privacy Policy" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();

    finish();
    expect(await screen.findByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
    await settle(900);
    expect(tabBar()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("button", { name: "Log Out" })).toBeInTheDocument();
  });

  it("a demo sees the same rows, and they open the same pages", async () => {
    await open("/more", { me: { isDemo: true } });
    for (const { heading } of PAGES) {
      fireEvent.click(screen.getByRole("button", { name: heading }));
      expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      await screen.findByRole("button", { name: "Log Out" });
    }
  });
});

describe("what the Privacy Policy says", () => {
  it("names every service the app calls, and where the data lives", async () => {
    await open("/privacy", { signedIn: false });
    const processors = within(screen.getByRole("region", { name: "Who Processes Your Data" })).getByRole("list");
    const text = processors.textContent;
    for (const name of ["Google Sign-In", "MongoDB Atlas", "Google Cloud", "Vercel", "Google Fonts", "push service"]) {
      expect(text, name).toContain(name);
    }
    expect(text).toMatch(/Singapore/);
  });

  it("says Google sees your IP address when a profile photo loads, and where Vercel and the database are", async () => {
    await open("/privacy", { signedIn: false });
    const item = (name) => within(screen.getByRole("region", { name: "Who Processes Your Data" }))
      .getAllByRole("listitem").find((li) => li.textContent.includes(name)).textContent;
    expect(item("Google Sign-In")).toMatch(/profile photo/i);
    expect(item("Google Sign-In")).toMatch(/IP address/);
    expect(item("Vercel")).toMatch(/global edge network/);
    expect(item("MongoDB Atlas")).toMatch(/Amazon Web Services in Singapore/);
  });

  it("covers retention, access requests, the named contact and the governing law", async () => {
    await open("/privacy", { signedIn: false });
    const text = pageText();
    expect(text).toMatch(/Delete Account/);
    expect(text).toMatch(/14 days/);
    expect(text).toMatch(/within 30 days/);
    expect(text).toMatch(/Shaun Teo/);
    expect(text).toMatch(/Personal Data Protection Act/);
    expect(text).toMatch(/no ads/i);
  });
});

describe("what the Terms say", () => {
  it("a free beta as-is, acceptable use, suspension, Singapore law, changes in the app", async () => {
    await open("/terms", { signedIn: false });
    const text = pageText();
    expect(text).toMatch(/free beta/i);
    expect(text).toMatch(/as is/i);
    expect(text).toMatch(/suspend/i);
    expect(text).toMatch(/laws of Singapore/);
    expect(text).toMatch(/in the app/i);
  });
});
