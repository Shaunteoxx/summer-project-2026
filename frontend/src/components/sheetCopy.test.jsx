// What these sheets say, whole (ADR 0041, ticket 104): each has two lines at
// 375px to say it in, so a word added here needs measuring again.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ clearSession: vi.fn() }) }));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), show: vi.fn() }),
}));

import DeleteAccountSheet from "@/components/DeleteAccountSheet";
import StreakBadgesSheet from "@/components/StreakBadgesSheet";

const sentence = () => screen.getByRole("dialog").querySelector("p");

describe("Streak Badges", () => {
  it("explains the ladder", () => {
    render(<StreakBadgesSheet open onClose={() => {}} currentStreak={7} longestStreak={12} />);
    expect(sentence().textContent).toBe(
      "Every 5 days on budget earns a badge. Go over and you're back to Bronze, unless you restore the day."
    );
  });
});

describe("Delete Account", () => {
  it("says what goes, with the warning in bold", () => {
    render(<DeleteAccountSheet open onClose={() => {}} />);
    expect(sentence().textContent).toBe(
      "Your account, transactions and savings history will be deleted. This can't be undone."
    );
    expect(sentence().querySelector("strong").textContent).toBe("This can't be undone.");
  });
});
