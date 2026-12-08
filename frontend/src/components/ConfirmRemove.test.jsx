// The one remove control every managed list shares. What matters is that it
// takes two deliberate taps, that the second one says what it does, and that
// an armed delete can always be backed out of.
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ConfirmRemove from "@/components/ConfirmRemove";

function Harness({ onConfirm }) {
  const [armed, setArmed] = useState(false);
  return (
    <ConfirmRemove
      name="Trust"
      armed={armed}
      onArm={() => setArmed(true)}
      onConfirm={onConfirm}
      onCancel={() => setArmed(false)}
    />
  );
}

describe("removing from a managed list", () => {
  it("arms on the first tap and removes only on the second", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    render(<Harness onConfirm={onConfirm} />);

    await user.click(screen.getByRole("button", { name: "Remove Trust" }));
    expect(onConfirm).not.toHaveBeenCalled();

    // ADR 0045: the confirm is a red bin, not the word, so a long name never
    // pushes the row onto a second line. Its name still says what it does.
    const confirm = screen.getByRole("button", { name: "Yes, remove Trust" });
    expect(confirm).toHaveTextContent("");
    expect(confirm.querySelector("svg")).not.toBeNull();
    expect(confirm).toHaveClass("text-negative");
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("can always be backed out of", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    render(<Harness onConfirm={onConfirm} />);

    await user.click(screen.getByRole("button", { name: "Remove Trust" }));
    await user.click(screen.getByRole("button", { name: "Keep Trust" }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remove Trust" })).toBeInTheDocument();
  });
});

describe("focus follows the control that replaces the pressed one", () => {
  it("arming moves focus to the confirm, and backing out returns it to the bin", async () => {
    const user = userEvent.setup();
    render(<Harness onConfirm={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Remove Trust" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Yes, remove Trust" }));

    await user.click(screen.getByRole("button", { name: "Keep Trust" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove Trust" }));
  });
});

describe("focus after a confirmed removal takes the row away", () => {
  function List({ names }) {
    const [items, setItems] = useState(names);
    const [armedName, setArmedName] = useState(null);
    return (
      <BottomSheet open onClose={() => {}} title="List">
        <ul>
          {items.map((n) => (
            <li key={n}>
              <button type="button">{`Open ${n}`}</button>
              <ConfirmRemove
                name={n}
                armed={armedName === n}
                onArm={() => setArmedName(n)}
                onConfirm={() => { setArmedName(null); setItems((c) => c.filter((x) => x !== n)); }}
                onCancel={() => setArmedName(null)}
              />
            </li>
          ))}
        </ul>
      </BottomSheet>
    );
  }
  const settle = () => act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
  const remove = async (user, n) => {
    await user.click(screen.getByRole("button", { name: `Remove ${n}` }));
    await user.click(screen.getByRole("button", { name: `Yes, remove ${n}` }));
    await settle();
  };

  it("lands on the next row's control", async () => {
    const user = userEvent.setup();
    render(<List names={["Alpha", "Beta", "Gamma"]} />);
    await settle();
    await remove(user, "Beta");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open Gamma" }));
  });

  it("lands on the previous row when the last row went", async () => {
    const user = userEvent.setup();
    render(<List names={["Alpha", "Beta"]} />);
    await settle();
    await remove(user, "Beta");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open Alpha" }));
  });

  it("lands on the sheet's first control when it was the only row", async () => {
    const user = userEvent.setup();
    render(<List names={["Alpha"]} />);
    await settle();
    await remove(user, "Alpha");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close dialog" }));
  });
});

// It is a control, not content: a long press must not select its label or open
// the callout, and a tap must not wait for a double-tap zoom.
describe("on a phone", () => {
  it("never selects its label and fires taps at once, armed or not", async () => {
    const user = userEvent.setup();
    render(<Harness onConfirm={() => {}} />);
    const check = () =>
      screen.getAllByRole("button").forEach((b) =>
        expect(b).toHaveClass("touch-manipulation", "select-none")
      );
    check();
    await user.click(screen.getByRole("button", { name: "Remove Trust" }));
    check();
  });
});
