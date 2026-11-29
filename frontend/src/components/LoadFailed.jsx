import { WifiOff } from "lucide-react";

import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";

/**
 * What a screen shows when its request failed: what didn't load, and a retry.
 * `reason` is what failureReason said; the busy wording matches ProtectedRoute's.
 */
export default function LoadFailed({ title, reason, onRetry, className }) {
  return (
    <EmptyState
      icon={WifiOff}
      className={className}
      title={title}
      body={
        reason === "busy"
          ? "The server is busy. Try again in a moment."
          : "Check your connection and try again."
      }
      action={
        <Button className="mt-[22px] w-auto px-5" onClick={onRetry}>
          Try Again
        </Button>
      }
    />
  );
}
