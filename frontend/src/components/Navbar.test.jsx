// The demo banner's "Load Sample Data". Loading replaces every entry, so the
// part worth pinning is that it asks first when there's something to lose.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

const loadDemoSample = vi.fn();
vi.mock("@/api/endpoints", () => ({
  loadDemoSample: (...args) => loadDemoSample(...args),
}));

let mockUser;
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mockUser, logout: vi.fn() }),
}));
const toastError = vi.fn();
const toastInfo = vi.fn();
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ error: (...a) => toastError(...a), info: (...a) => toastInfo(...a) }),
}));

// Not under test, and it needs a ThemeProvider.
vi.mock("@/components/ThemeToggle", () => ({ default: () => null }));

import Navbar from "@/components/Navbar";

const assign = vi.fn();

beforeEach(() => {
  mockUser = { isDemo: true, demoSampleLoaded: false };
  loadDemoSample.mockReset();
  toastError.mockReset();
  toastInfo.mockReset();
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign });
});

const show = () =>
  render(
    <MemoryRouter>
      <Navbar />
    </MemoryRouter>
  );

describe("the demo banner", () => {
  it("offers sample data to an empty sandbox, and reloads onto it", async () => {
    loadDemoSample.mockResolvedValue({});
    const user = userEvent.setup();
    show();

    await user.click(screen.getByRole("button", { name: "Load Sample Data" }));

    expect(loadDemoSample).toHaveBeenCalledWith({ replace: false });
    expect(assign).toHaveBeenCalledWith("/");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks before replacing entries the visitor already added", async () => {
    loadDemoSample
      .mockRejectedValueOnce({ response: { status: 409, data: { existing: 3 } } })
      .mockResolvedValueOnce({});
    const user = userEvent.setup();
    show();

    await user.click(screen.getByRole("button", { name: "Load Sample Data" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText(/3 entries/)).toBeInTheDocument();
    // Nothing is replaced until they say so.
    expect(assign).not.toHaveBeenCalled();

    await user.click(sheet.getByRole("button", { name: "Replace" }));
    expect(loadDemoSample).toHaveBeenLastCalledWith({ replace: true });
    expect(assign).toHaveBeenCalledWith("/");
  });

  it("leaves everything alone when the visitor cancels", async () => {
    loadDemoSample.mockRejectedValueOnce({
      response: { status: 409, data: { existing: 1 } },
    });
    const user = userEvent.setup();
    show();

    await user.click(screen.getByRole("button", { name: "Load Sample Data" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText(/1 entry/)).toBeInTheDocument();
    await user.click(sheet.getByRole("button", { name: "Cancel" }));

    expect(loadDemoSample).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it("says a load is already running instead of asking to replace", async () => {
    loadDemoSample.mockRejectedValue({ response: { status: 409, data: { loading: true } } });
    const user = userEvent.setup();
    show();

    await user.click(screen.getByRole("button", { name: "Load Sample Data" }));

    expect(toastInfo).toHaveBeenCalledWith("Sample data is already loading");
    expect(toastError).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load Sample Data" })).toBeEnabled();
  });

  it("closes the replace prompt if another load got there first", async () => {
    loadDemoSample
      .mockRejectedValueOnce({ response: { status: 409, data: { existing: 3 } } })
      .mockRejectedValueOnce({ response: { status: 409, data: { loading: true } } });
    const user = userEvent.setup();
    show();

    await user.click(screen.getByRole("button", { name: "Load Sample Data" }));
    const sheet = within(await screen.findByRole("dialog"));
    await user.click(sheet.getByRole("button", { name: "Replace" }));

    expect(toastInfo).toHaveBeenCalledWith("Sample data is already loading");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("says so when loading fails", async () => {
    loadDemoSample.mockRejectedValue({ response: { status: 500 } });
    const user = userEvent.setup();
    show();

    await user.click(screen.getByRole("button", { name: "Load Sample Data" }));
    expect(toastError).toHaveBeenCalledWith("Couldn't load sample data. Please try again.");
    expect(screen.getByRole("button", { name: "Load Sample Data" })).toBeEnabled();
  });

  it("stops offering it once loaded", () => {
    mockUser = { isDemo: true, demoSampleLoaded: true };
    show();
    expect(screen.queryByRole("button", { name: "Load Sample Data" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
  });

  it("isn't there at all for a real account", () => {
    mockUser = { isDemo: false };
    show();
    expect(screen.queryByText(/Demo/)).not.toBeInTheDocument();
  });
});

describe("the header's height, for scroll clearance (K1)", () => {
  it("publishes it as --header-clear (height + 12px) so focus scrolls below the banner too", () => {
    const spy = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(151);
    const { unmount } = show();
    expect(document.documentElement.style.getPropertyValue("--header-clear")).toBe("163px");
    unmount();
    expect(document.documentElement.style.getPropertyValue("--header-clear")).toBe("");
    spy.mockRestore();
  });
});

// Ticket 122 (ADR 0041): at 200% text the wordmark wraps to two lines, so the
// bar grows to hold it rather than holding a fixed 52px and cutting it.
describe("the bar at large text", () => {
  it("grows from 52px instead of holding a fixed height", () => {
    show();
    const bar = screen.getByRole("banner").firstElementChild;
    expect(bar.className).toMatch(/\bmin-h-\[52px\]/);
    expect(bar.className).not.toMatch(/(^|\s)h-\[52px\]/);
  });

  it("lets the wordmark wrap to two lines then end in an ellipsis, and keeps the avatar target 44px", () => {
    show();
    expect(screen.getByText("Broke No More")).toHaveClass("line-clamp-2");
    const avatar = screen.getByRole("button", { name: "Your profile" });
    expect(avatar).toHaveClass("h-11", "w-11", "shrink-0");
  });
});
