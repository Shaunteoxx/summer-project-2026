import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import BrandLoader from "@/components/BrandLoader";

export default function ProtectedRoute({ children }) {
  const { user, loading, loadError, refresh } = useAuth();

  if (loading) {
    return <BrandLoader />;
  }

  if (!user && loadError) {
    const busy = loadError === "busy";
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-canvas p-6 text-center">
        <div className="max-w-sm space-y-4" role="status">
          <h1 className="text-title">{busy ? "Server Busy" : "Can't Reach the Server"}</h1>
          <p className="text-sm text-ink-3">
            {busy
              ? "Too many requests just now. You're still signed in; try again in a moment."
              : "Check your connection and try again. You're still signed in."}
          </p>
          <button
            type="button"
            className="h-11 rounded-md bg-ink px-5 font-semibold text-surface"
            onClick={refresh}
          >
            Try Again
          </button>
        </div>
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children;
}
