// Ticket 26: /auth/callback only takes a token that answers a sign-in this
// browser started. Anything else is a link somebody sent.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import AuthCallback from "./AuthCallback";
import { AuthProvider } from "@/hooks/useAuth";
import { googleSignInUrl } from "@/lib/oauthNonce";

const fetchMe = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchMe: (...a) => fetchMe(...a),
  refreshSession: () => Promise.reject(new Error("not in this test")),
  endSession: vi.fn(),
}));
vi.mock("@/components/BrandLoader", () => ({ default: () => <p>loading</p> }));

/** What the API does with the nonce it was sent: hands it straight back. */
const startSignIn = () => new URL(googleSignInUrl(), "http://api.test").searchParams.get("nonce");

function open(url) {
  window.history.pushState(null, "", url);
  render(
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/login" element={<p>login screen</p>} />
          <Route path="/" element={<p>home screen</p>} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  fetchMe.mockResolvedValue({ id: "u1" });
});

describe("AuthCallback", () => {
  it("signs in when the nonce matches, and forgets the nonce", async () => {
    const nonce = startSignIn();
    open(`/auth/callback#token=new-token&nonce=${nonce}`);
    expect(await screen.findByText("home screen")).toBeInTheDocument();
    expect(localStorage.getItem("bnm_token")).toBe("new-token");
    expect(sessionStorage.length).toBe(0);
    expect(window.location.hash).toBe("");
  });

  const refused = {
    "this browser never started sign-in": () => "#token=theirs&nonce=" + "a".repeat(32),
    "the nonce is missing": () => (startSignIn(), "#token=theirs"),
    "the nonce is wrong": () => (startSignIn(), "#token=theirs&nonce=" + "a".repeat(32)),
    "the nonce is blank": () => (startSignIn(), "#token=theirs&nonce="),
    "the token is in the query string": () => `?token=theirs&nonce=${startSignIn()}`,
  };
  for (const [name, suffix] of Object.entries(refused)) {
    it(`stores nothing and lands on /login when ${name}`, async () => {
      open(`/auth/callback${suffix()}`);
      expect(await screen.findByText("login screen")).toBeInTheDocument();
      expect(localStorage.getItem("bnm_token")).toBeNull();
      expect(window.location.hash + window.location.search).toBe("");
    });
  }

  it("leaves an existing session alone", async () => {
    localStorage.setItem("bnm_token", "mine");
    startSignIn();
    open("/auth/callback#token=theirs&nonce=" + "a".repeat(32));
    expect(await screen.findByText("login screen")).toBeInTheDocument();
    expect(localStorage.getItem("bnm_token")).toBe("mine");
  });

  it("still takes the real redirect after a forged link", async () => {
    const nonce = startSignIn();
    open("/auth/callback#token=theirs&nonce=" + "a".repeat(32));
    expect(await screen.findByText("login screen")).toBeInTheDocument();
    open(`/auth/callback#token=new-token&nonce=${nonce}`);
    expect(await screen.findByText("home screen")).toBeInTheDocument();
    expect(localStorage.getItem("bnm_token")).toBe("new-token");
  });
});
