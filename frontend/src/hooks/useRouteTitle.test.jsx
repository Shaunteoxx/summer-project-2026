import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { useRouteTitle } from "@/hooks/useRouteTitle";

function Probe() {
  useRouteTitle();
  return null;
}
const titleAt = (path) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Probe />
    </MemoryRouter>
  );
  return document.title;
};

describe("the browser tab's title follows the page (K4)", () => {
  it.each([
    ["/", "Home · Broke No More"],
    ["/transactions", "Transactions · Broke No More"],
    ["/tracker", "Tracker · Broke No More"],
    ["/stats", "Stats · Broke No More"],
    ["/plan", "Plan · Broke No More"],
    ["/friends", "Friends · Broke No More"],
    ["/more", "More · Broke No More"],
    ["/login", "Log In · Broke No More"],
  ])("%s", (path, title) => {
    expect(titleAt(path)).toBe(title);
  });

  it("an unknown route is just the app's name", () => {
    expect(titleAt("/nowhere")).toBe("Broke No More");
  });
});
