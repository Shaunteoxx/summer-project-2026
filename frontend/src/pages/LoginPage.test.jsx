// Ticket 26: starting Google sign-in leaves a nonce behind for the callback.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import LoginPage from "./LoginPage";
import { googleSignInUrl } from "@/lib/oauthNonce";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: null, loading: false, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ error: vi.fn() }) }));

beforeEach(() => sessionStorage.clear());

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
