// Ties the token that comes back from Google sign-in to this browser having
// started it. sessionStorage survives the same-tab round trip through Google
// and is gone with the tab.
const KEY = "bnm_oauth_nonce";

/** The URL that starts Google sign-in, remembering the nonce it carries. */
export function googleSignInUrl() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(KEY, nonce);
  return `${import.meta.env.VITE_API_URL || ""}/api/auth/google?nonce=${nonce}`;
}

/** True once, for the nonce this tab is waiting for. A wrong one changes nothing. */
export function claimNonce(nonce) {
  const expected = sessionStorage.getItem(KEY);
  if (!expected || nonce !== expected) return false;
  sessionStorage.removeItem(KEY);
  return true;
}
