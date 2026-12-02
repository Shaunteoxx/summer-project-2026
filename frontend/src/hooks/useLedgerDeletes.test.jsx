// The delete and its Undo toast share one clock (ticket 55): the real toast
// provider, the real hook, and a fixed clock. Hover or focus on the toast stops
// both, so Undo is never on screen once the delete has been sent.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

// A leaving toast goes at once: when it goes is under test, not how.
vi.mock("framer-motion", async () => {
  const React = await import("react");
  const strip = ({ layout, initial, animate, exit, transition, drag, dragElastic, dragConstraints, whileDrag, onDragEnd, ...rest }) => rest;
  return {
    AnimatePresence: ({ children }) => children,
    motion: new Proxy({}, { get: (_, tag) => React.forwardRef((props, ref) => React.createElement(tag, { ...strip(props), ref })) }),
  };
});

const removeTransaction = vi.fn();
const removeTransfer = vi.fn();
vi.mock("@/api/endpoints", () => ({
  removeTransaction: (...a) => removeTransaction(...a),
  removeTransfer: (...a) => removeTransfer(...a),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
vi.mock("@/hooks/useRecurring", () => ({ useRecurring: () => ({ rules: [] }) }));

import { ToastProvider } from "@/hooks/useToast";
import { useLedgerDeletes } from "@/hooks/useLedgerDeletes";

const land = vi.fn();
const onSettled = vi.fn();
function Harness() {
  const [transactions, setTransactions] = useState([{ _id: "t1", description: "Lunch" }]);
  const [transfers, setTransfers] = useState([]);
  const { handleDelete } = useLedgerDeletes({
    transactions,
    setTransactions,
    transfers,
    setTransfers,
    land,
    onSettled,
  });
  return (
    <>
      <ul>
        {transactions.map((t) => (
          <li key={t._id}>{t.description}</li>
        ))}
      </ul>
      <button onClick={() => handleDelete("t1")}>Delete Lunch</button>
    </>
  );
}

const tick = (ms) => act(() => vi.advanceTimersByTime(ms));
const mount = () =>
  render(
    <ToastProvider>
      <Harness />
    </ToastProvider>
  );
const del = () => fireEvent.click(screen.getByRole("button", { name: "Delete Lunch" }));
const undoShown = () => screen.queryByRole("button", { name: "Undo" });

beforeEach(() => {
  vi.useFakeTimers();
  removeTransaction.mockReset().mockResolvedValue({});
  removeTransfer.mockReset().mockResolvedValue({});
  land.mockReset();
  onSettled.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("the undo window", () => {
  it("sends the delete and takes Undo down together, at ten seconds", () => {
    mount();
    del();
    tick(9999);
    expect(undoShown()).not.toBeNull();
    expect(removeTransaction).not.toHaveBeenCalled();
    tick(1);
    expect(removeTransaction).toHaveBeenCalledWith("t1");
    expect(undoShown()).toBeNull();
  });

  it("holds the delete while the pointer is on the toast", () => {
    mount();
    del();
    tick(4000);
    const card = screen.getByRole("status");
    fireEvent.pointerEnter(card);
    tick(60000);
    expect(removeTransaction).not.toHaveBeenCalled();
    expect(undoShown()).not.toBeNull();

    fireEvent.pointerLeave(card);
    tick(5999);
    expect(removeTransaction).not.toHaveBeenCalled();
    expect(undoShown()).not.toBeNull();
    tick(1);
    expect(removeTransaction).toHaveBeenCalledTimes(1);
    expect(undoShown()).toBeNull();
  });

  it("holds the delete while Undo has focus, and Undo still works after a long stay", () => {
    mount();
    del();
    tick(8000);
    act(() => undoShown().focus());
    tick(60000);
    expect(removeTransaction).not.toHaveBeenCalled();
    fireEvent.click(undoShown());
    expect(screen.getByText("Lunch")).toBeInTheDocument();
    tick(60000);
    expect(removeTransaction).not.toHaveBeenCalled();
  });

  it("never has Undo on screen after the delete is sent, at any moment", () => {
    mount();
    del();
    const card = screen.getByRole("status");
    // Hover on and off in odd slices; the two clocks must stay together.
    for (const [on, ms] of [[0, 1300], [1, 700], [0, 2111], [1, 50], [0, 4000], [1, 3], [0, 5000]]) {
      fireEvent[on ? "pointerEnter" : "pointerLeave"](card);
      for (let i = 0; i < ms; i += 1) {
        tick(1);
        if (removeTransaction.mock.calls.length) expect(undoShown()).toBeNull();
        else expect(undoShown()).not.toBeNull();
      }
    }
    expect(removeTransaction).toHaveBeenCalledTimes(1);
  });

  it("sends once, and dismisses the toast, when the page is left", () => {
    const { unmount } = mount();
    del();
    fireEvent.pointerEnter(screen.getByRole("status"));
    unmount();
    expect(removeTransaction).toHaveBeenCalledTimes(1);
    tick(60000);
    expect(removeTransaction).toHaveBeenCalledTimes(1);
  });
});
