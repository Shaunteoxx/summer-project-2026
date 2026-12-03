// An iPhone Home Screen app's viewport follows its content: a document shorter
// than the screen leaves the viewport the status bar's height short, and the
// dock and sheets end above a dead strip. Measured on iOS 26.6 (402x874): 812
// with a short page, 874 once the content reached it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keepScreenHeight } from "./screenHeight";

const root = document.documentElement;
let stop;

function device({ standalone = true, width = 402, screen = [402, 874] } = {}) {
  vi.stubGlobal("screen", { width: screen[0], height: screen[1] });
  Object.defineProperty(navigator, "standalone", { configurable: true, value: standalone });
  Object.defineProperty(root, "clientWidth", { configurable: true, value: width });
}

beforeEach(() => device());

afterEach(() => {
  stop?.();
  stop = undefined;
  root.style.minHeight = "";
  delete navigator.standalone;
  delete root.clientWidth;
  vi.unstubAllGlobals();
});

describe("keepScreenHeight", () => {
  it("keeps an installed app's document as tall as the screen", () => {
    stop = keepScreenHeight();
    expect(root.style.minHeight).toBe("874px");
  });

  it("uses the screen's short side when the phone is turned", () => {
    stop = keepScreenHeight();
    // iOS reports screen.width and screen.height upright however it is held.
    device({ width: 874 });
    window.dispatchEvent(new Event("resize"));
    expect(root.style.minHeight).toBe("402px");
    device();
    window.dispatchEvent(new Event("resize"));
    expect(root.style.minHeight).toBe("874px");
  });

  it("leaves a window that isn't the whole screen alone, as in iPad split view", () => {
    stop = keepScreenHeight();
    device({ width: 320 });
    window.dispatchEvent(new Event("resize"));
    expect(root.style.minHeight).toBe("");
  });

  it.each([false, null])("leaves a browser tab alone (standalone %s)", (standalone) => {
    device({ standalone });
    stop = keepScreenHeight();
    expect(root.style.minHeight).toBe("");
  });
});
