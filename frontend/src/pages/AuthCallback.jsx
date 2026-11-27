import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { setToken } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import BrandLoader from "@/components/BrandLoader";
import { claimNonce } from "@/lib/oauthNonce";

/**
 * Receives #token=...&nonce=... from the OAuth redirect. Only a nonce this tab
 * made gets its token stored; any other link goes to /login and changes nothing.
 */
export default function AuthCallback() {
  const navigate = useNavigate();
  const { refresh } = useAuth();

  useEffect(() => {
    // The hash fragment only: it stays out of server logs.
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const token = hashParams.get("token");
    window.history.replaceState(null, "", window.location.pathname);
    if (token && claimNonce(hashParams.get("nonce"))) {
      setToken(token);
      refresh()
        .then(() => navigate("/", { replace: true }))
        .catch(() => navigate("/login", { replace: true }));
    } else {
      navigate("/login", { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <BrandLoader />;
}
