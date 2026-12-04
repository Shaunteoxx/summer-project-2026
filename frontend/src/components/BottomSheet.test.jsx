// The sheet's behaviour around the on-screen keyboard.
//
// iOS Safari doesn't shrink the layout viewport when the keyboard opens, so a
// fixed-position sheet stays anchored to the bottom of the page and sits behind
// it — you focus the description, type, and see nothing. jsdom has no
// visualViewport, so these fake one and drive its events.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import BottomSheet from "@/components/BottomSheet";

const LAYOUT_HEIGHT = 800;

/** Install a controllable visualViewport, as mobile Safari would provide. */
function installViewport() {
  const listeners = { resize: [], scroll: [] };
  const vv = {
    height: LAYOUT_HEIGHT,
    offsetTop: 0,
    addEventListener: (type, fn) => listeners[type]?.push(fn),
    removeEventListener: (type, fn) => {
      listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
    },
  };
  window.visualViewport = vv;
  window.innerHeight = LAYOUT_HEIGHT;

  return {
    /** Open a keyboard `px` tall, optionally with Safari scrolling by `offsetTop`. */
    openKeyboard(px, offsetTop = 0) {
      act(() => {
        vv.height = LAYOUT_HEIGHT - px - offsetTop;
        vv.offsetTop = offsetTop;
        listeners.resize.forEach((fn) => fn());
      });
    },
    close() {
      act(() => {
        vv.height = LAYOUT_HEIGHT;
        vv.offsetTop = 0;
        listeners.resize.forEach((fn) => fn());
      });
    },
    listenerCount: () => listeners.resize.length + listeners.scroll.length,
  };
}

/** The draggable sheet element that carries the offset. */
const sheet = () => screen.getByRole("dialog");
/** The card inside it, which is what gets height-capped. */
const panel = () => sheet().firstElementChild;

let viewport;

beforeEach(() => {
  viewport = installViewport();
});

afterEach(() => {
  delete window.visualViewport;
});

describe("keeping the sheet clear of the keyboard", () => {
  it("sits flush with the bottom while no keyboard is up", () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    expect(sheet().style.bottom).toBe("");
    // Capped even with no keyboard. A sheet that sized to its content grew off
    // the top of the screen once it had enough in it — where there is nothing
    // to scroll with, because the scroller inside never gets shorter than what
    // it holds. 92dvh keeps the backdrop visible so it still reads as a sheet.
    expect(panel().style.maxHeight).toBe("92dvh");
  });

  it("lifts by exactly what the keyboard covers", () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    viewport.openKeyboard(300);
    expect(sheet().style.bottom).toBe("300px");
  });

  it("caps its height to the space left, so a tall form can't run off the top", () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    viewport.openKeyboard(300);
    // Without this a lifted sheet just moves its overflow from the bottom of
    // the screen to the top, where there's no way to scroll it back.
    expect(panel().style.maxHeight).toBe("492px"); // 800 layout - 300 keyboard - 8
  });

  it("discounts the page scroll Safari does to reveal the field", () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    // Keyboard 300 tall, and Safari scrolled the layout viewport 120 to show
    // the input. Only 300 is actually covered; lifting by 420 would leave a gap.
    viewport.openKeyboard(300, 120);
    expect(sheet().style.bottom).toBe("300px");
  });

  it("drops back down when the keyboard closes", () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    viewport.openKeyboard(300);
    viewport.close();
    expect(sheet().style.bottom).toBe("");
    // Back to the resting cap, not to uncapped.
    expect(panel().style.maxHeight).toBe("92dvh");
  });

  it("ignores shifts too small to be a keyboard", () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    // A collapsing URL bar or a rubber-band scroll. Reacting would make the
    // sheet twitch every time the toolbar animates.
    viewport.openKeyboard(60);
    expect(sheet().style.bottom).toBe("");
  });

  it("stops listening once it closes", () => {
    const { rerender } = render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    expect(viewport.listenerCount()).toBeGreaterThan(0);

    rerender(
      <BottomSheet open={false} onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    expect(viewport.listenerCount()).toBe(0);
  });

  it("brings the focused field back into view once it has resized", () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    const input = screen.getByLabelText("Description");
    input.scrollIntoView = vi.fn();
    act(() => input.focus());

    viewport.openKeyboard(300);

    // The field is focused before the keyboard finishes opening, so the
    // browser's own scroll-into-view ran against the pre-keyboard geometry.
    expect(input.scrollIntoView).toHaveBeenCalled();
  });

  it("survives a browser with no visualViewport at all", () => {
    delete window.visualViewport;
    render(
      <BottomSheet open onClose={() => {}} title="Add Expense">
        <input aria-label="Description" />
      </BottomSheet>
    );
    expect(sheet().style.bottom).toBe("");
  });
});

// S1: framer-motion gives a pressable button tabindex="0" even when it is
// disabled, and a disabled control can't take focus. The trap must skip it.
describe("the focus trap ignores controls that can't take focus", () => {
  const tab = (shiftKey = false) =>
    act(() => {
      document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true })
      );
    });

  const sheetEndingDisabled = () =>
    render(
      <BottomSheet open onClose={() => {}} title="Amount">
        <input aria-label="Sum" />
        <button type="button" tabIndex={0} disabled>Use Amount</button>
      </BottomSheet>
    );

  it("Tab from the last enabled control wraps to the first", async () => {
    sheetEndingDisabled();
    const input = screen.getByLabelText("Sum");
    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
    act(() => input.focus());
    tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close dialog" }));
  });

  it("Shift+Tab from the first control wraps to the last enabled one", async () => {
    sheetEndingDisabled();
    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
    act(() => screen.getByRole("button", { name: "Close dialog" }).focus());
    tab(true);
    expect(document.activeElement).toBe(screen.getByLabelText("Sum"));
  });

  it("a sheet whose only enabled control is Close keeps focus on it", async () => {
    render(
      <BottomSheet open onClose={() => {}} title="Empty">
        <button type="button" tabIndex={0} disabled>Add</button>
      </BottomSheet>
    );
    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
    const close = screen.getByRole("button", { name: "Close dialog" });
    act(() => close.focus());
    tab();
    expect(document.activeElement).toBe(close);
    tab(true);
    expect(document.activeElement).toBe(close);
  });
});

// S2: a sheet's inner view replaces the one before, so the control that was
// pressed unmounts and focus falls to <body>.
describe("moving between a sheet's inner views", () => {
  function Views() {
    const [view, setView] = useState("list");
    return (
      <BottomSheet open onClose={() => {}} title="Views" view={view}>
        {view === "list" ? (
          <div key="list">
            <button type="button">Other</button>
            <button type="button" onClick={() => setView("form")}>Open form</button>
          </div>
        ) : (
          <div key="form">
            <input aria-label="Name" />
            <button type="button" onClick={() => setView("list")}>Done</button>
          </div>
        )}
      </BottomSheet>
    );
  }
  const settle = () => act(async () => { await new Promise((r) => requestAnimationFrame(r)); });

  it("lands focus inside the new view, and back on the opener when returning", async () => {
    const user = userEvent.setup();
    render(<Views />);
    await settle();

    await user.click(screen.getByRole("button", { name: "Open form" }));
    await settle();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);

    await user.click(screen.getByRole("button", { name: "Done" }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open form" }));
  });

  it("a second visit to the form lands where the first did, not on what left it", async () => {
    const user = userEvent.setup();
    render(<Views />);
    await settle();
    const landings = [];
    for (let round = 0; round < 3; round += 1) {
      await user.click(screen.getByRole("button", { name: "Open form" }));
      await settle();
      landings.push(document.activeElement);
      await user.click(screen.getByRole("button", { name: "Done" }));
      await settle();
    }
    const close = screen.getByRole("button", { name: "Close dialog" });
    expect(landings).toEqual([close, close, close]);
  });

  it("closing from the form leaves nothing behind for the next opening", async () => {
    const user = userEvent.setup();
    function Reopen() {
      const [open, setOpen] = useState(true);
      const [view, setView] = useState("list");
      return (
        <>
          <button type="button" onClick={() => { setView("list"); setOpen(true); }}>Reopen</button>
          <BottomSheet open={open} onClose={() => setOpen(false)} title="Views" view={view}>
            {view === "list" ? (
              <div key="list">
                <button type="button" onClick={() => setView("form")}>Open form</button>
              </div>
            ) : (
              <div key="form">
                <input aria-label="Name" />
                <button type="button" onClick={() => setView("list")}>Done</button>
              </div>
            )}
          </BottomSheet>
        </>
      );
    }
    render(<Reopen />);
    await settle();
    await user.click(screen.getByRole("button", { name: "Open form" }));
    await settle();
    act(() => screen.getByRole("button", { name: "Done" }).focus());
    await user.keyboard("{Escape}");
    await settle();
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    await settle();
    await user.click(screen.getByRole("button", { name: "Open form" }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close dialog" }));
  });
});

// Focus that has left the sheet (its control unmounted or went disabled, so
// focus fell to <body>) must come back in on the next Tab, not go behind it.
describe("Tab with focus outside the sheet", () => {
  const press = (shiftKey = false) =>
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true })
      );
    });
  const settle = () => act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
  const sheetWithTwo = () => (
    <BottomSheet open onClose={() => {}} title="One">
      <input aria-label="Sum" />
      <button type="button">Last</button>
    </BottomSheet>
  );

  it("lands on the first control from <body>, and on the last with Shift", async () => {
    render(sheetWithTwo());
    await settle();
    act(() => document.activeElement.blur());
    expect(document.activeElement).toBe(document.body);
    press();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close dialog" }));
    act(() => document.activeElement.blur());
    press(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Last" }));
  });

  it("pulls in a control on the page behind the sheet", async () => {
    render(
      <>
        <button type="button">Behind</button>
        {sheetWithTwo()}
      </>
    );
    await settle();
    act(() => screen.getByRole("button", { name: "Behind" }).focus());
    press();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close dialog" }));
  });

  it("leaves focus alone inside another dialog, such as the tour card, or a toast", async () => {
    render(
      <>
        <div role="dialog" aria-modal="true" aria-label="Tour">
          <button type="button">Tour next</button>
        </div>
        <div data-toast-viewport="">
          <button type="button">Undo</button>
        </div>
        {sheetWithTwo()}
      </>
    );
    await settle();
    for (const name of ["Tour next", "Undo"]) {
      act(() => screen.getByRole("button", { name }).focus());
      press();
      expect(document.activeElement).toBe(screen.getByRole("button", { name }));
    }
  });

  it("only the top of two stacked sheets pulls focus in", async () => {
    render(
      <BottomSheet open onClose={() => {}} title="Outer">
        <button type="button">Outer control</button>
        <BottomSheet open onClose={() => {}} title="Inner">
          <button type="button">Inner control</button>
        </BottomSheet>
      </BottomSheet>
    );
    await settle();
    act(() => document.activeElement.blur());
    press();
    const inner = screen.getByRole("dialog", { name: "Inner" });
    expect(inner.contains(document.activeElement)).toBe(true);
  });
});

// Safari never focuses a button you tap, so there is no focusin to learn the
// opener from; the press itself has to be recorded.
describe("returning to the control that was pressed, where taps don't focus", () => {
  function Views() {
    const [view, setView] = useState("list");
    return (
      <BottomSheet open onClose={() => {}} title="Views" view={view}>
        {view === "list" ? (
          <div key="list">
            <button type="button" onClick={() => setView("form")}>First row</button>
            <button type="button" onClick={() => setView("form")}>Second row</button>
          </div>
        ) : (
          <div key="form">
            <button type="button" onClick={() => setView("list")}>Done</button>
          </div>
        )}
      </BottomSheet>
    );
  }
  const settle = () => act(async () => { await new Promise((r) => requestAnimationFrame(r)); });

  it("goes back to the pressed control even though the tap never focused it", async () => {
    render(<Views />);
    await settle();
    const second = screen.getByRole("button", { name: "Second row" });
    fireEvent.pointerDown(second);
    fireEvent.click(second); // no focus, as in Safari
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Second row" }));
  });

  it("tells two controls with the same name apart", async () => {
    function Twins() {
      const [view, setView] = useState("list");
      return (
        <BottomSheet open onClose={() => {}} title="Twins" view={view}>
          {view === "list" ? (
            <div key="list">
              <button type="button" aria-label="Edit Rent" onClick={() => setView("form")}>a</button>
              <button type="button" aria-label="Edit Rent" onClick={() => setView("form")}>b</button>
            </div>
          ) : (
            <div key="form"><button type="button" onClick={() => setView("list")}>Done</button></div>
          )}
        </BottomSheet>
      );
    }
    render(<Twins />);
    await settle();
    const twins = screen.getAllByRole("button", { name: "Edit Rent" });
    fireEvent.pointerDown(twins[1]);
    fireEvent.click(twins[1]);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await settle();
    expect(document.activeElement).toBe(screen.getAllByRole("button", { name: "Edit Rent" })[1]);
  });
});
