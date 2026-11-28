// Only a 401 ends a session. A rate limit (429) or a failed request on the
// first load must leave the token alone and say what happened, not drop the
// user on the login screen.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const fetchMe = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchMe: (...a) => fetchMe(...a),
  refreshSession: vi.fn(),
  endSession: vi.fn(),
}));
vi.mock("@/lib/push", () => ({ currentSubscription: vi.fn() }));

import { AuthProvider } from "@/hooks/useAuth";
import ProtectedRoute from "@/components/ProtectedRoute";

const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

beforeEach(() => {
  fetchMe.mockReset();
  localStorage.clear();
  const now = Math.floor(Date.now() / 1000);
  localStorage.setItem(
    "bnm_token",
    `${b64({ alg: "HS256" })}.${b64({ id: "u1", iat: now, exp: now + 7 * 86400 })}.sig`
  );
});

const show = () =>
  render(
    <MemoryRouter initialEntries={["/"]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<p>Login Screen</p>} />
          <Route path="/" element={<ProtectedRoute><p>Home Screen</p></ProtectedRoute>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );

const refused = (status) => Object.assign(new Error(`status ${status}`), { response: { status, data: {} } });

describe("opening the app while the account can't be loaded", () => {
  it("a rate limit keeps the session and says the server is busy", async () => {
    fetchMe.mockRejectedValue(refused(429));
    show();

    expect(await screen.findByText("Server Busy")).toBeInTheDocument();
    expect(screen.queryByText("Login Screen")).not.toBeInTheDocument();
    expect(localStorage.getItem("bnm_token")).toBeTruthy();
  });

  it("Try Again signs you in once the server answers", async () => {
    fetchMe.mockRejectedValueOnce(refused(429)).mockResolvedValueOnce({ id: "u1" });
    show();

    await userEvent.setup().click(await screen.findByRole("button", { name: "Try Again" }));

    expect(await screen.findByText("Home Screen")).toBeInTheDocument();
  });

  it("tapping Try Again twice quickly asks the server once", async () => {
    let answer;
    fetchMe.mockRejectedValueOnce(refused(429));
    show();
    const button = await screen.findByRole("button", { name: "Try Again" });
    fetchMe.mockClear();
    fetchMe.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    await userEvent.setup().dblClick(button);

    expect(fetchMe).toHaveBeenCalledTimes(1);
    answer({ id: "u1" });
    expect(await screen.findByText("Home Screen")).toBeInTheDocument();
  });

  it("Try Again goes one surface darker when pressed, like every button", async () => {
    fetchMe.mockRejectedValue(refused(429));
    show();

    const button = await screen.findByRole("button", { name: "Try Again" });
    expect(button).toHaveClass("bg-ink", "active:bg-ink-2", "h-11");
  });

  it("a failed request keeps the session and says it couldn't connect", async () => {
    fetchMe.mockRejectedValue(new Error("Network Error"));
    show();

    expect(await screen.findByText("Can't Reach the Server")).toBeInTheDocument();
    expect(screen.queryByText("Login Screen")).not.toBeInTheDocument();
    expect(localStorage.getItem("bnm_token")).toBeTruthy();
  });

  it("a 401 still signs out", async () => {
    fetchMe.mockRejectedValue(refused(401));
    show();

    expect(await screen.findByText("Login Screen")).toBeInTheDocument();
  });
});
