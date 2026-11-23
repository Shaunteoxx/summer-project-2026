// ADR 0006: a demo is an anonymous, throwaway identity and can't rename itself.
// The sheet shows its name read-only with a short reason, and saves only the
// avatar, so the server's 403 is never what the visitor meets.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const updateProfile = vi.fn(() => Promise.resolve());
vi.mock("@/api/endpoints", () => ({ updateProfile: (...a) => updateProfile(...a) }));

let mockIsDemo = false;
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { username: "demo_visitor", avatar: "", isDemo: mockIsDemo },
    refresh: vi.fn(() => Promise.resolve()),
  }),
}));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

import EditProfileSheet from "./EditProfileSheet";

beforeEach(() => {
  updateProfile.mockClear();
  mockIsDemo = false;
});

describe("Edit Profile as a demo", () => {
  it("shows the name read-only with the reason, and saves only the avatar", async () => {
    mockIsDemo = true;
    render(<EditProfileSheet open onClose={() => {}} />);
    const field = screen.getByLabelText("Display Name");
    expect(field).toHaveValue("demo_visitor");
    expect(field).toBeDisabled();
    expect(screen.getByText("Not available in the demo")).toBeInTheDocument();
    expect(screen.queryByText(/Friends find you by this/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Save Changes/ }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    const sent = updateProfile.mock.calls[0][0];
    expect(sent).not.toHaveProperty("username");
    expect(sent).toHaveProperty("avatar");
  });
});

describe("Edit Profile as a real account", () => {
  it("keeps the name editable and sends it", async () => {
    render(<EditProfileSheet open onClose={() => {}} />);
    const field = screen.getByLabelText("Display Name");
    expect(field).toBeEnabled();
    expect(screen.queryByText("Not available in the demo")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Save Changes/ }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalled());
    expect(updateProfile.mock.calls[0][0]).toMatchObject({ username: "demo_visitor" });
  });
});
