// A toast's clock stops while it is hovered or focused (ticket 55, K2): a
// keyboard user who has reached Undo must not watch it time out under them.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

// Plain elements, and a presence that drops a leaving toast at once: what is
// under test is when a toast goes, not how it animates out.
vi.mock("framer-motion", async () => {
  const React = await import("react");
  const strip = ({ layout, initial, animate, exit, transition, drag, dragElastic, dragConstraints, whileDrag, onDragEnd, ...rest }) => rest;
  return {
    AnimatePresence: ({ children }) => children,
    motion: new Proxy({}, { get: (_, tag) => React.forwardRef((props, ref) => React.createElement(tag, { ...strip(props), ref })) }),
  };
});

import { ToastProvider, useToast } from "@/hooks/useToast";

let toast;
function Grab() {
  toast = useToast();
  return null;
}
const renderProvider = () =>
  render(
    <ToastProvider>
      <Grab />
    </ToastProvider>
  );
const tick = (ms) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("toast timing", () => {
  it("closes on its own after its duration", () => {
    renderProvider();
    act(() => toast.show({ message: "Hello", duration: 3000 }));
    tick(2999);
    expect(screen.getByText("Hello")).toBeInTheDocument();
    tick(1);
    expect(screen.queryByText("Hello")).not.toBeInTheDocument();
  });

  it("waits while hovered and carries on with what was left", () => {
    renderProvider();
    act(() => toast.show({ message: "Hello", duration: 3000 }));
    const card = screen.getByRole("status");
    tick(2000);
    fireEvent.pointerEnter(card);
    tick(60000);
    expect(screen.getByText("Hello")).toBeInTheDocument();
    fireEvent.pointerLeave(card);
    tick(999);
    expect(screen.getByText("Hello")).toBeInTheDocument();
    tick(1);
    expect(screen.queryByText("Hello")).not.toBeInTheDocument();
  });

  it("waits while anything inside it has focus", () => {
    renderProvider();
    act(() =>
      toast.show({ message: "Hello", duration: 3000, action: { label: "Undo", onClick: vi.fn() } })
    );
    tick(1000);
    act(() => screen.getByRole("button", { name: "Undo" }).focus());
    tick(60000);
    expect(screen.getByText("Hello")).toBeInTheDocument();
    act(() => screen.getByRole("button", { name: "Undo" }).blur());
    tick(2000);
    expect(screen.queryByText("Hello")).not.toBeInTheDocument();
  });

  it("stays paused until both hover and focus are gone", () => {
    renderProvider();
    act(() =>
      toast.show({ message: "Hello", duration: 3000, action: { label: "Undo", onClick: vi.fn() } })
    );
    const card = screen.getByRole("status");
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => undo.focus());
    fireEvent.pointerEnter(card);
    act(() => undo.blur());
    tick(60000);
    expect(screen.getByText("Hello")).toBeInTheDocument();
    fireEvent.pointerLeave(card);
    tick(3000);
    expect(screen.queryByText("Hello")).not.toBeInTheDocument();
  });

  it("tells its owner when it pauses and resumes", () => {
    renderProvider();
    const onPause = vi.fn();
    const onResume = vi.fn();
    act(() => toast.show({ message: "Hello", duration: 3000, onPause, onResume }));
    const card = screen.getByRole("status");
    fireEvent.pointerEnter(card);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onResume).not.toHaveBeenCalled();
    fireEvent.pointerLeave(card);
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("tells the action whether it was pressed from the keyboard", () => {
    renderProvider();
    const onClick = vi.fn();
    act(() => toast.show({ message: "Hello", action: { label: "Undo", onClick } }));
    // A keyboard-activated click has detail 0; a pointer click has 1 or more.
    fireEvent.click(screen.getByRole("button", { name: "Undo" }), { detail: 0 });
    expect(onClick).toHaveBeenCalledWith({ keyboard: true });
  });

  it("leaves a toast with no duration up until dismissed", () => {
    renderProvider();
    act(() => toast.show({ message: "Hello", duration: 0 }));
    tick(600000);
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  // A toast that leaves while held must still tell its owner, or the owner's
  // clock stays stopped for good.
  it("tells its owner to resume when it is dismissed while hovered", () => {
    renderProvider();
    const onResume = vi.fn();
    let id;
    act(() => {
      id = toast.show({ message: "Hello", duration: 3000, onResume });
    });
    fireEvent.pointerEnter(screen.getByRole("status"));
    act(() => toast.dismiss(id));
    expect(onResume).toHaveBeenCalledTimes(1);
    // A pointerleave that finds nothing there adds nothing.
    tick(5000);
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("tells its owner to resume when it is pushed out while focused", () => {
    renderProvider();
    const onResume = vi.fn();
    act(() => {
      toast.show({ message: "First", duration: 3000, onResume, action: { label: "Undo", onClick: vi.fn() } });
    });
    act(() => screen.getByRole("button", { name: "Undo" }).focus());
    act(() => {
      toast.show({ message: "Two", duration: 0 });
      toast.show({ message: "Three", duration: 0 });
      toast.show({ message: "Four", duration: 0 });
    });
    expect(screen.queryByText("First")).not.toBeInTheDocument();
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("doesn't call resume for a toast that was never held", () => {
    renderProvider();
    const onResume = vi.fn();
    let id;
    act(() => {
      id = toast.show({ message: "Hello", duration: 3000, onResume });
    });
    act(() => toast.dismiss(id));
    expect(onResume).not.toHaveBeenCalled();
  });
});
