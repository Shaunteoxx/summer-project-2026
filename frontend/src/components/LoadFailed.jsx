import { WifiOff } from "lucide-react";

import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";

/** What a screen shows when its request failed: what didn't load, and a retry. */
export default function LoadFailed({ title, onRetry, className }) {
  return (
    <EmptyState
      icon={WifiOff}
      className={className}
      title={title}
      body="Check your connection and try again."
      action={
        <Button className="mt-[22px] w-auto px-5" onClick={onRetry}>
          Try Again
        </Button>
      }
    />
  );
}
