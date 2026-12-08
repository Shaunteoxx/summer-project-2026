// Ticket 26: starting Google sign-in leaves a nonce behind for the callback.
import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import LoginPage from "./LoginPage";
import { googleSignInUrl } from "@/lib/oauthNonce";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: null, loading: false, refresh: vi.fn() }),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
});

describe("Google sign-in", () => {
  it("remembers a nonce when the button is tapped", async () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(sessionStorage.getItem("bnm_oauth_nonce")).toMatch(/^[0-9a-f]{32}$/);
  });

  it("sends the nonce it remembered, a new one each time", () => {
    const first = googleSignInUrl();
    expect(first).toBe(`/api/auth/google?nonce=${sessionStorage.getItem("bnm_oauth_nonce")}`);
    expect(googleSignInUrl()).not.toBe(first);
  });
});

// ADR 0007, amended 2026-11-28: a visitor whose sandbox was retired to make
// room is sent here with the reason in the address, and told why, with a way to
// start a new one.
describe("a demo retired because the demo was full", () => {
  // StrictMode as the app runs it, which runs each effect twice on arrival.
  const land = (at = "/login?ended=demo-full") =>
    render(
      <StrictMode>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path="/login" element={<><LoginPage /><Where /></>} />
          </Routes>
        </MemoryRouter>
      </StrictMode>
    );

  it("says why the demo ended and offers a new one", () => {
    land();
    expect(toast.info).toHaveBeenCalledTimes(1);
    const [message, opts] = toast.info.mock.calls[0];
    expect(message).toMatch(/demo was full/i);
    expect(opts.action.label).toBe("New Demo");
  });

  it("says it once: the reason leaves the address", () => {
    land();
    expect(screen.getByTestId("where").textContent).toBe("/login");
    expect(toast.info).toHaveBeenCalledTimes(1);
  });

  it("says nothing to someone who just opened the sign-in screen", () => {
    land("/login");
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

// Ticket 42: a cancelled or failed Google sign-in lands here with
// ?error=oauth, and is told once.
describe("a Google sign-in that did not complete", () => {
  it("says so once, as the app runs it, and takes the reason out of the address", () => {
    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/login?error=oauth"]}>
          <Routes>
            <Route path="/login" element={<><LoginPage /><Where /></>} />
          </Routes>
        </MemoryRouter>
      </StrictMode>
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("where").textContent).toBe("/login");
  });
});

// Ticket 18: Google sent a new account id for an email another account holds.
describe("a Google sign-in whose email already belongs to another account", () => {
  it("says what happened and what to do, once, and takes the reason out of the address", () => {
    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/login?error=email-taken"]}>
          <Routes>
            <Route path="/login" element={<><LoginPage /><Where /></>} />
          </Routes>
        </MemoryRouter>
      </StrictMode>
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    const [message] = toast.error.mock.calls[0];
    expect(message).toMatch(/email/i);
    expect(message).not.toBe("Google sign-in could not be completed. Please try again.");
    expect(screen.getByTestId("where").textContent).toBe("/login");
  });
});

function Where() {
  const { pathname, search } = useLocation();
  return <span data-testid="where">{pathname + search}</span>;
}
