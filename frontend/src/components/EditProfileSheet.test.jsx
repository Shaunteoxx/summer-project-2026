// ADR 0006: a demo is an anonymous, throwaway identity and can't rename itself.
// The sheet shows its username read-only with a short reason and never sends
// it, so the server's 403 is never what the visitor meets.
// ADR 0015: beside the username, an optional display name that only greets
// you. The field that edits the username is labelled "Username".
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const updateProfile = vi.fn(() => Promise.resolve());
vi.mock("@/api/endpoints", () => ({ updateProfile: (...a) => updateProfile(...a) }));

let mockIsDemo = false;
let mockDisplayName = "";
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { username: "demo_visitor", displayName: mockDisplayName, avatar: "", isDemo: mockIsDemo },
    refresh: vi.fn(() => Promise.resolve()),
  }),
}));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

import EditProfileSheet from "./EditProfileSheet";

// A save goes on after the request (refresh, close, toast). Each test that
// saves waits for the close, so none is still running when the next renders.
let onClose;
const saved = () => waitFor(() => expect(onClose).toHaveBeenCalled());
// The sheet focuses its first control a frame after it opens. Typing before
// that frame loses every key after the focus moves.
const opened = async () => {
  render(<EditProfileSheet open onClose={onClose} />);
  await waitFor(() => expect(document.activeElement?.tagName).toBe("BUTTON"));
};

beforeEach(() => {
  onClose = vi.fn();
  updateProfile.mockClear();
  mockIsDemo = false;
  mockDisplayName = "";
});

describe("Edit Profile as a demo", () => {
  it("shows the username read-only with the reason, and never sends it", async () => {
    mockIsDemo = true;
    render(<EditProfileSheet open onClose={onClose} />);
    const field = screen.getByLabelText("Username");
    expect(field).toHaveValue("demo_visitor");
    expect(field).toBeDisabled();
    expect(screen.getByText("Not available in the demo")).toBeInTheDocument();
    expect(screen.queryByText(/Friends find you by this/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Save Changes/ }));
    await saved();
    expect(updateProfile).toHaveBeenCalledTimes(1);
    const sent = updateProfile.mock.calls[0][0];
    expect(sent).not.toHaveProperty("username");
    expect(sent).toHaveProperty("avatar");
  });
});

describe("Edit Profile as a real account", () => {
  it("keeps the name editable and sends it", async () => {
    render(<EditProfileSheet open onClose={onClose} />);
    const field = screen.getByLabelText("Username");
    expect(field).toBeEnabled();
    expect(screen.queryByText("Not available in the demo")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Save Changes/ }));
    await saved();
    expect(updateProfile.mock.calls[0][0]).toMatchObject({ username: "demo_visitor" });
  });
});

describe("the display name", () => {
  const field = () => screen.getByLabelText(/Display Name/);
  const save = () => userEvent.click(screen.getByRole("button", { name: /Save Changes/ }));

  it("shows the one saved, and the username as what's used without one", () => {
    mockDisplayName = "Mei Ling";
    render(<EditProfileSheet open onClose={onClose} />);
    expect(field()).toHaveValue("Mei Ling");
    expect(field()).toHaveAttribute("placeholder", "demo_visitor");
  });

  it("sends it trimmed", async () => {
    await opened();
    await userEvent.type(field(), "  Mei Ling  ");
    await save();
    await saved();
    expect(updateProfile.mock.calls[0][0]).toMatchObject({ displayName: "Mei Ling" });
  });

  it("sends blank to clear it", async () => {
    mockDisplayName = "Mei Ling";
    await opened();
    await userEvent.clear(field());
    await userEvent.type(field(), "   ");
    await save();
    await saved();
    expect(updateProfile.mock.calls[0][0]).toMatchObject({ displayName: "" });
  });

  it("takes 20 emoji, counting each as one character", async () => {
    await opened();
    await userEvent.type(field(), "🐼".repeat(20));
    await save();
    await saved();
    expect(updateProfile.mock.calls[0][0]).toMatchObject({ displayName: "🐼".repeat(20) });
  });

  it("says inline when it's over 20 characters, and sends nothing", async () => {
    await opened();
    await userEvent.type(field(), "陈".repeat(21));
    await save();
    expect(screen.getByText("Keep it to 20 characters or fewer.")).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  // ADR 0023: the length error shows while you type, not only on Save.
  it("says it's over 20 characters as you type the 21st, and clears it once back to 20", async () => {
    await opened();
    await userEvent.type(field(), "a".repeat(20));
    expect(screen.queryByText("Keep it to 20 characters or fewer.")).not.toBeInTheDocument();
    expect(field()).not.toHaveAttribute("aria-invalid", "true");
    await userEvent.type(field(), "b");
    expect(screen.getByText("Keep it to 20 characters or fewer.")).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(field(), "{Backspace}");
    expect(screen.queryByText("Keep it to 20 characters or fewer.")).not.toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-invalid", "false");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  // ADR 0023: Home must greet someone you can see.
  it("says inline when it's only characters you can't see, and sends nothing", async () => {
    await opened();
    await userEvent.click(field());
    await userEvent.paste("\u200B\u200B");
    await save();
    expect(screen.getByText("Type a name you can see, or clear the field.")).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("says inline when a tab is inside it, and sends nothing", async () => {
    await opened();
    await userEvent.click(field());
    await userEvent.paste("Mei\tLing");
    await save();
    expect(screen.getByText("Keep it on one line, with no tabs or hidden characters.")).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("is editable in a demo, which sends it without the username", async () => {
    mockIsDemo = true;
    await opened();
    expect(field()).toBeEnabled();
    await userEvent.type(field(), "Visitor");
    await save();
    await saved();
    const sent = updateProfile.mock.calls[0][0];
    expect(sent).not.toHaveProperty("username");
    expect(sent).toMatchObject({ displayName: "Visitor" });
  });
});
