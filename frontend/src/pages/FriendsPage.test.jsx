// Friends with nobody added yet.
//
// A one-row leaderboard isn't a board, so a card takes its place: your own rate
// and one action. The step it names is a field already on this screen, so the
// button focuses that rather than sending anyone anywhere.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  localToday: () => "2026-09-06",
}));

const fetchRequests = vi.fn();
const fetchComparison = vi.fn();
const searchUsers = vi.fn();
const removeFriend = vi.fn();
const sendFriendRequest = vi.fn();
const toastError = vi.fn();
vi.mock("@/api/endpoints", () => ({
  fetchRequests: (...a) => fetchRequests(...a),
  fetchComparison: (...a) => fetchComparison(...a),
  searchUsers: (...a) => searchUsers(...a),
  sendFriendRequest: (...a) => sendFriendRequest(...a),
  acceptFriendRequest: vi.fn(),
  declineFriendRequest: vi.fn(),
  removeFriend: (...a) => removeFriend(...a),
}));

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: (...a) => toastError(...a), info: vi.fn() }),
}));
vi.mock("@/hooks/useDemoGuard", () => ({ useDemoGuard: () => () => false }));
import FriendsPage from "@/pages/FriendsPage";

const me = { id: "u1", username: "sam", percentageSaved: 42, isMe: true };
const mate = { id: "u2", username: "alex", percentageSaved: 31 };

const show = async (leaderboard, through = "2026-08-31") => {
  fetchRequests.mockResolvedValue([]);
  fetchComparison.mockResolvedValue({ through, leaderboard });
  render(<FriendsPage />);
  // Either the board or the no-friends card, once the figures are in.
  await screen.findByText(`${leaderboard[0].percentageSaved}%`);
};

beforeEach(() => {
  fetchRequests.mockReset();
  fetchComparison.mockReset();
  searchUsers.mockReset();
  removeFriend.mockReset();
  sendFriendRequest.mockReset();
  toastError.mockReset();
  // jsdom has no layout, so scrollIntoView isn't implemented on elements.
  Element.prototype.scrollIntoView = vi.fn();
});

const findAFriend = () => screen.queryByRole("button", { name: "Find a Friend" });
const searchField = () => screen.getByLabelText("Search users by username");

describe("with no friends", () => {
  it("shows your own rate and what a friend would add, not a one-row board", async () => {
    await show([me]);
    expect(screen.getByText("42%")).toBeInTheDocument();
    expect(screen.getByText("Your Savings Rate So Far")).toBeInTheDocument();
    expect(screen.getByText("Add a friend to see how it compares.")).toBeInTheDocument();
    expect(screen.queryByText("Leaderboard")).not.toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
    expect(screen.queryByText("Find someone")).not.toBeInTheDocument();
  });

  it("focuses the search field, which is already on this page", async () => {
    const user = userEvent.setup();
    await show([me]);
    await user.click(findAFriend());
    await waitFor(() => expect(searchField()).toHaveFocus());
  });

  it("scrolls it back into view", async () => {
    const user = userEvent.setup();
    await show([me]);
    await user.click(findAFriend());
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("shows 0% for someone with nothing finished yet, as the board scores them", async () => {
    await show([{ ...me, percentageSaved: 0 }], null);
    expect(screen.getByText("0%")).toBeInTheDocument();
    expect(findAFriend()).toBeInTheDocument();
  });

  it("keeps the tour's leaderboard step pointed at something", async () => {
    await show([me]);
    expect(
      document.querySelector('[data-tour="friends.leaderboard"]')
    ).toContainElement(findAFriend());
  });
});

describe("with one friend", () => {
  it("shows the leaderboard and no card", async () => {
    await show([me, mate]);
    expect(screen.getByText("Leaderboard")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByText("Add a friend to see how it compares.")).not.toBeInTheDocument();
    // Loose on purpose: an exact string would pass here if the label changed.
    expect(screen.queryByText(/your savings rate so far/i)).not.toBeInTheDocument();
    expect(findAFriend()).not.toBeInTheDocument();
  });
});

describe("before there is a board to read", () => {
  it("offers nothing while it loads", () => {
    fetchRequests.mockResolvedValue([]);
    fetchComparison.mockReturnValue(new Promise(() => {}));
    render(<FriendsPage />);
    expect(screen.getByText("Leaderboard")).toBeInTheDocument();
    expect(findAFriend()).not.toBeInTheDocument();
    expect(screen.queryByText("Add a friend to see how it compares.")).not.toBeInTheDocument();
  });

  it("doesn't claim you have no friends when the request failed", async () => {
    fetchRequests.mockResolvedValue([]);
    fetchComparison.mockRejectedValue(new Error("Network Error"));
    render(<FriendsPage />);
    await waitFor(() => expect(fetchComparison).toHaveBeenCalled());
    await act(async () => {});
    expect(findAFriend()).not.toBeInTheDocument();
    expect(screen.queryByText("Add a friend to see how it compares.")).not.toBeInTheDocument();
  });
});

describe("trying again after a failed load", () => {
  it("fetches again and shows the board", async () => {
    const user = userEvent.setup();
    fetchRequests.mockResolvedValue([]);
    fetchComparison
      .mockRejectedValueOnce(new Error("Network Error"))
      .mockResolvedValue({ through: "2026-08-31", leaderboard: [me, mate] });
    render(<FriendsPage />);

    await user.click(await screen.findByRole("button", { name: "Try Again" }));

    expect(await screen.findByText("31%")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try Again" })).not.toBeInTheDocument();
  });
});

// The board scores everyone all-time, over windows that have finished. Scoring
// the period each player was in the middle of put everyone near 100% on day 2
// and ranked them by who had logged least, so the header named your window;
// now it names where your own figures stop.
describe("what the header claims the board is", () => {
  it("names the figure as all-time rather than as this period", async () => {
    await show([me, mate]);
    expect(screen.getByText(/All-Time Savings Rate/)).toBeInTheDocument();
  });

  it("says which day your own figures run up to", async () => {
    await show([me, mate]);
    expect(screen.getByText(/up to 31 Aug 26/)).toBeInTheDocument();
  });

  it("says nothing extra when no window is being held back", async () => {
    // Days mode in the gap between two periods: everything counts already.
    await show([me, mate], null);
    expect(screen.getByText("All-Time Savings Rate")).toBeInTheDocument();
    expect(screen.queryByText(/up to/)).not.toBeInTheDocument();
  });
});

// ADR 0035: a name wraps to two lines and then ends in an ellipsis, and the
// "You" marker is never what gets dropped. jsdom has no layout, so this pins
// the structure that gives that: the name in its own two-line box, the marker
// beside it that cannot shrink.
describe("your own long username on the board", () => {
  const longMe = { ...me, username: "a".repeat(20) };

  it("wraps in two lines, and You stays outside the clamped name", async () => {
    await show([longMe, mate]);
    const name = screen.getByText(longMe.username);
    expect(name).toHaveClass("line-clamp-2", "break-words");
    const you = screen.getByText("You");
    expect(name).not.toContainElement(you);
    expect(you).toHaveClass("shrink-0");
  });
});

// ADR 0035: a request's name and its line wrap to two lines rather than
// cutting at one, and when the buttons leave the text too little room the row
// wraps them onto their own line. Accept and Decline stay 44px tall.
describe("friend requests at a narrow width", () => {
  const request = { id: "r1", username: "MMMMMMMMMMMMMMMMMMMM" };

  it("lets the name and the line wrap, and the buttons drop below when short of room", async () => {
    fetchRequests.mockResolvedValue([request]);
    fetchComparison.mockResolvedValue({ through: "2026-08-31", leaderboard: [me, mate] });
    render(<FriendsPage />);
    const name = await screen.findByText(request.username);
    const line = screen.getByText("Wants to compare");
    for (const el of [name, line]) {
      expect(el).toHaveClass("line-clamp-2", "break-words");
      expect(el).not.toHaveClass("truncate");
    }
    expect(name.closest("li")).toHaveClass("flex-wrap");
    for (const label of ["Accept", "Decline"]) {
      const button = screen.getByRole("button", { name: new RegExp(label) });
      expect(button).toHaveClass("h-11", "min-w-11");
    }
  });
});

// ADR 0044: the API sends no Google photo for someone who isn't a friend yet,
// so a search row draws their monogram, or the Twemoji they chose.
describe("search results for people who aren't friends yet", () => {
  const search = async (results) => {
    const user = userEvent.setup();
    searchUsers.mockResolvedValue(results);
    await show([me]);
    await user.type(searchField(), "zed{Enter}");
    await screen.findByText("Results · " + results.length);
  };

  it("shows a monogram where the photo would be", async () => {
    await search([{ id: "u9", username: "zedmonogram", profilePicture: "", avatar: "", status: "none" }]);
    const row = screen.getByText("zedmonogram").closest("li");
    expect(row.querySelector("img")).toBeNull();
    expect(row).toHaveTextContent("Z");
  });

  it("shows the Twemoji they chose", async () => {
    await search([{ id: "u9", username: "zedcat", profilePicture: "", avatar: "cat", status: "none" }]);
    const row = screen.getByText("zedcat").closest("li");
    expect(row.querySelector("img")).toHaveAttribute("alt", "zedcat's avatar");
  });
});

// ADR 0044: a friendship can be withdrawn from the friend's row. Two taps, as
// every removal in the app: the bin arms it, the red bin commits, the cross backs
// out. The row goes at once; a failed request puts it back with a toast.
describe("removing a friend", () => {
  const arm = async (user) => {
    await show([me, mate]);
    await user.click(screen.getByRole("button", { name: "Remove alex as a friend" }));
  };

  it("offers no removal on your own row", async () => {
    await show([me, mate]);
    expect(screen.getAllByRole("button", { name: /as a friend/ })).toHaveLength(1);
  });

  // ADR 0045: the armed row stays one line. The red bin and the cross take the
  // grey bin's place beside the rate, with no caption line and no line of
  // their own. jsdom has no layout, so the line count is measured in the app.
  it("arms in place, with no caption and no line of its own", async () => {
    const user = userEvent.setup();
    await arm(user);
    const row = screen.getByText("alex").closest("li");
    const confirm = within(row).getByRole("button", { name: "Yes, remove alex as a friend" });
    expect(row).not.toHaveTextContent(/leave each other/i);
    expect(confirm.closest("li > span")).not.toHaveClass("basis-full");
  });

  it("asks first, and the cross keeps the friend", async () => {
    const user = userEvent.setup();
    await arm(user);
    expect(removeFriend).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Keep alex as a friend" }));
    expect(removeFriend).not.toHaveBeenCalled();
    expect(screen.getByText("alex")).toBeInTheDocument();
  });

  it("takes the row off the board and calls the API once confirmed", async () => {
    const user = userEvent.setup();
    removeFriend.mockResolvedValue({});
    await arm(user);
    await user.click(screen.getByRole("button", { name: "Yes, remove alex as a friend" }));
    expect(removeFriend).toHaveBeenCalledWith("u2");
    expect(screen.queryByText("alex")).not.toBeInTheDocument();
    // Nobody left but you: the no-friends card takes the board's place.
    expect(await screen.findByText("Your Savings Rate So Far")).toBeInTheDocument();
  });

  it("puts the row back in its place with a toast when the request fails", async () => {
    const user = userEvent.setup();
    const third = { id: "u3", username: "bo", percentageSaved: 10 };
    let reject;
    removeFriend.mockReturnValue(new Promise((_, r) => (reject = r)));
    fetchRequests.mockResolvedValue([]);
    fetchComparison.mockResolvedValue({ through: null, leaderboard: [me, mate, third] });
    render(<FriendsPage />);
    await screen.findByText("31%");
    await user.click(screen.getByRole("button", { name: "Remove alex as a friend" }));
    await user.click(screen.getByRole("button", { name: "Yes, remove alex as a friend" }));
    expect(screen.queryByText("alex")).not.toBeInTheDocument();
    await act(async () => reject(new Error("Network Error")));
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[1]).toContain("alex");
    expect(rows[2]).toContain("bo");
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/couldn.t remove/i));
  });

  it("treats a 404 as already removed", async () => {
    const user = userEvent.setup();
    removeFriend.mockRejectedValue({ response: { status: 404 } });
    await arm(user);
    await user.click(screen.getByRole("button", { name: "Yes, remove alex as a friend" }));
    await act(async () => {});
    expect(screen.queryByText("alex")).not.toBeInTheDocument();
    expect(toastError).not.toHaveBeenCalled();
  });
});

// Break-ui findings (320px, worst-case names).
describe("the board's columns and the search names", () => {
  it("keeps your own rate in the column the friends' rates are in", async () => {
    await show([me, mate]);
    const mine = screen.getByText("You").closest("li");
    const theirs = screen.getByText("alex").closest("li");
    // Their row ends in the Remove control (44px);
    // yours keeps the same 44px as margin on the rate.
    expect(within(mine).getByText("42%")).toHaveClass("mr-11");
    expect(within(theirs).getByText("31%")).not.toHaveClass("mr-11");
  });

  it("wraps a long searched name to two lines rather than cutting it at one", async () => {
    const user = userEvent.setup();
    searchUsers.mockResolvedValue([
      { id: "u9", username: "Aleksandra Wiśniewska-Kowalczyk", profilePicture: "", avatar: "", status: "none" },
    ]);
    await show([me]);
    await user.type(searchField(), "a{Enter}");
    const name = await screen.findByText("Aleksandra Wiśniewska-Kowalczyk");
    expect(name).toHaveClass("line-clamp-2", "break-words");
    expect(name).not.toHaveClass("truncate");
  });
});

// ADR 0044 addendum: twenty requests may wait at once. The 21st is refused, and
// the toast says why in the server's words rather than "try again".
describe("sending a request past the cap", () => {
  const CAP = "You have 20 friend requests waiting. Send more once some are answered.";

  const add = async () => {
    const user = userEvent.setup();
    searchUsers.mockResolvedValue([{ id: "u9", username: "zed", profilePicture: "", avatar: "", status: "none" }]);
    await show([me]);
    await user.type(searchField(), "zed{Enter}");
    await screen.findByText("Results · 1");
    await user.click(screen.getByRole("button", { name: /Add/ }));
  };

  it("shows the server's message as a toast and leaves the row addable", async () => {
    sendFriendRequest.mockRejectedValue({ response: { status: 400, data: { message: CAP } } });
    await add();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(CAP));
    expect(screen.queryByText("Requested")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add/ })).toBeInTheDocument();
  });

  it("keeps the generic toast when the network fails", async () => {
    sendFriendRequest.mockRejectedValue(new Error("Network Error"));
    await add();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't send request. Please try again."));
  });
});
