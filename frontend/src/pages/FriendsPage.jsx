import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Search, UserPlus } from "lucide-react";

import PageWrapper from "@/components/PageWrapper";
import Avatar from "@/components/Avatar";
import ConfirmRemove from "@/components/ConfirmRemove";
import LoadFailed from "@/components/LoadFailed";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  searchUsers,
  fetchRequests,
  fetchComparison,
  sendFriendRequest,
  acceptFriendRequest,
  declineFriendRequest,
  removeFriend,
} from "@/api/endpoints";
import { useToast } from "@/hooks/useToast";
import { useDemoGuard } from "@/hooks/useDemoGuard";
import { cn, localToday } from "@/lib/utils";
import { failureReason } from "@/lib/failure";
import { formatDay } from "@/lib/period";
import { useTour } from "@/tour/TourProvider";
import { fadeUp, staggerContainer, fadeScaleItem } from "@/animations/variants";

export default function FriendsPage() {
  const toast = useToast();
  const guard = useDemoGuard();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [requests, setRequests] = useState([]);
  const [comparison, setComparison] = useState(null);
  // Why the leaderboard didn't load, while there is none to show.
  const [failed, setFailed] = useState(false);
  // The friend whose Remove is waiting on a second tap; one at a time.
  const [armedId, setArmedId] = useState(null);
  useTour("friends", Boolean(comparison));
  useTour("tip.friend-request", requests.length > 0);
  // The no-friends card's button acts on this: the field is already on the page.
  const searchRef = useRef(null);
  // The board lists you plus your friends, so a single row means none yet.
  const alone = comparison?.leaderboard.length === 1;

  const findFriend = () => {
    searchRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    // The scroll above is the smooth one; focus must not jump there first.
    searchRef.current?.focus({ preventScroll: true });
  };

  const loadRequests = () => fetchRequests().then(setRequests).catch(() => {});
  const loadComparison = () => {
    setFailed(false);
    return fetchComparison(localToday())
      .then(setComparison)
      .catch((err) => {
        setFailed(failureReason(err));
        // A board already on screen stays, so a failed refresh needs the toast.
        if (comparison) toast.error("Couldn't load the leaderboard. Please try again.");
      });
  };

  useEffect(() => {
    loadRequests();
    loadComparison();
    // Once, on arrival. Both loaders are recreated each render but do the
    // same thing, so re-running on them would only refetch in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const found = await searchUsers(query.trim());
      setResults(found);
      if (found.length === 0) toast.info(`No users found for “${query.trim()}”`);
    } catch {
      toast.error("Search failed. Please try again.");
    } finally {
      setSearching(false);
    }
  };

  const handleSend = async (id) => {
    if (guard()) return;
    const username = results.find((u) => u.id === id)?.username;
    try {
      await sendFriendRequest(id);
      setResults((prev) =>
        prev.map((u) => (u.id === id ? { ...u, status: "pending" } : u))
      );
      toast.success(username ? `Request sent to ${username}` : "Friend request sent");
    } catch (err) {
      // A refusal says why (twenty requests already waiting, ADR 0044 addendum).
      toast.error(err?.response?.data?.message || "Couldn't send request. Please try again.");
    }
  };

  const handleAccept = async (id) => {
    if (guard()) return;
    const username = requests.find((r) => r.id === id)?.username;
    try {
      await acceptFriendRequest(id);
      setRequests((prev) => prev.filter((r) => r.id !== id));
      loadComparison();
      toast.success(username ? `You're now friends with ${username}` : "Friend request accepted");
    } catch {
      toast.error("Couldn't accept request. Please try again.");
    }
  };

  const handleDecline = async (id) => {
    if (guard()) return;
    const username = requests.find((r) => r.id === id)?.username;
    try {
      await declineFriendRequest(id);
      setRequests((prev) => prev.filter((r) => r.id !== id));
      toast.info(username ? `Declined ${username}'s request` : "Request declined");
    } catch {
      toast.error("Couldn't decline request. Please try again.");
    }
  };

  // Optimistic (ADR 0044): the row goes at once, and comes back where it was if
  // the request fails. A 404 means the friendship was already gone, so it stays
  // gone.
  const handleRemove = async (id) => {
    if (guard()) return;
    setArmedId(null);
    const board = comparison.leaderboard;
    const at = board.findIndex((p) => p.id === id);
    const gone = board[at];
    if (!gone) return;
    setComparison((c) => ({ ...c, leaderboard: c.leaderboard.filter((p) => p.id !== id) }));
    setResults((prev) =>
      prev.map((u) => (u.id === id ? { ...u, status: "none", profilePicture: "" } : u))
    );
    try {
      await removeFriend(id);
    } catch (err) {
      if (err?.response?.status === 404) return;
      setComparison((c) => {
        if (c.leaderboard.some((p) => p.id === id)) return c;
        const next = [...c.leaderboard];
        next.splice(Math.min(at, next.length), 0, gone);
        return { ...c, leaderboard: next };
      });
      setResults((prev) => prev.map((u) => (u.id === id ? { ...u, status: "friends" } : u)));
      toast.error(`Couldn't remove ${gone.username}. Please try again.`);
    }
  };

  return (
    <PageWrapper>
      <motion.div variants={fadeUp} initial="initial" animate="animate">
        <h1 className="text-title-lg">Friends</h1>
        {/* The board scores everyone all-time, over the windows that have
            finished. It used to score the period each of you was in the middle
            of, which put every player near 100% on day 2 and made the ranking
            mostly about who had logged least — so the header named your window;
            now it names where your own figures stop. */}
        <p className="mt-1 text-[13px] text-ink-3">
          All-Time Savings Rate
          {comparison?.through
            ? ` · up to ${formatDay(comparison.through, { withYear: true, shortYear: true })}`
            : ""}
        </p>
      </motion.div>

      {/* Search sits bare on the canvas. It was a card with its own "Find
          people" heading, which made one input into a titled section. */}
      <motion.form
        variants={fadeUp}
        initial="initial"
        animate="animate"
        onSubmit={handleSearch}
        className="relative mt-4"
        data-tour="friends.search"
      >
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
          aria-hidden="true"
        />
        <Input
          ref={searchRef}
          type="search"
          aria-label="Search users by username"
          placeholder="Find someone by username"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-10"
          disabled={searching}
        />
      </motion.form>

      {results.length > 0 && (
        <ListSection label={`Results · ${results.length}`}>
          <motion.ul
            variants={staggerContainer(0.06, 0.05)}
            initial="initial"
            animate="animate"
            key={results.length + query}
            className="[&>*+*]:border-t [&>*+*]:border-hairline"
          >
            {results.map((u) => (
              <motion.li key={u.id} variants={fadeScaleItem} className="flex items-center gap-3 px-4 py-[13px]">
                <Avatar user={u} className="h-[34px] w-[34px]" />
                <span className="line-clamp-2 min-w-0 flex-1 break-words text-[15px] font-medium tracking-[-0.01em]">
                  {u.username}
                </span>
                {u.status === "friends" ? (
                  <RowNote>Friends</RowNote>
                ) : u.status === "pending" ? (
                  <RowNote>Requested</RowNote>
                ) : u.status === "incoming" ? (
                  <RowNote>Wants to add you</RowNote>
                ) : (
                  <PillButton onClick={() => handleSend(u.id)}>
                    <UserPlus aria-hidden="true" className="h-3.5 w-3.5" /> Add
                  </PillButton>
                )}
              </motion.li>
            ))}
          </motion.ul>
        </ListSection>
      )}

      {requests.length > 0 && (
        <ListSection label={`Requests · ${requests.length}`} data-tour="friends.requests">
          <motion.ul
            variants={staggerContainer(0.08, 0.05)}
            initial="initial"
            animate="animate"
            className="[&>*+*]:border-t [&>*+*]:border-hairline"
          >
            {requests.map((r) => (
              <motion.li key={r.id} variants={fadeScaleItem} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-[13px]">
                <Avatar user={r} className="h-[34px] w-[34px] shrink-0" />
                {/* Names and lines wrap to two lines (ADR 0035). Short of room
                    for 136px of text beside the buttons, the buttons drop to
                    their own line instead of squeezing it. */}
                <span className="min-w-[8.5rem] flex-1">
                  <span className="line-clamp-2 break-words text-[15px] font-medium tracking-[-0.01em]">
                    {r.username}
                  </span>
                  <span className="mt-0.5 line-clamp-2 break-words text-meta text-ink-3">
                    Wants to compare
                  </span>
                </span>
                <span className="ml-auto flex shrink-0 gap-1.5">
                  <PillButton
                    variant="outline"
                    aria-label={`Decline ${r.username}'s friend request`}
                    onClick={() => handleDecline(r.id)}
                  >
                    Decline
                  </PillButton>
                  <PillButton
                    aria-label={`Accept ${r.username}'s friend request`}
                    onClick={() => handleAccept(r.id)}
                  >
                    Accept
                  </PillButton>
                </span>
              </motion.li>
            ))}
          </motion.ul>
        </ListSection>
      )}

      {/* Leaderboard. The bars are gone: with a rank column and the rate
          written out, a bar scaled to the leader added a second encoding of
          the same number and made a list of five people look like a chart. */}
      <section className="mt-6" data-tour={comparison ? "friends.leaderboard" : undefined}>
        {!alone && (
          <h2 className="mb-2.5 px-0.5 text-overline text-ink-3">Leaderboard</h2>
        )}
        {!comparison && failed ? (
          <LoadFailed
            title="Couldn't Load the Leaderboard"
            reason={failed}
            onRetry={loadComparison}
          />
        ) : !comparison ? (
          <div className="border-y border-hairline bg-surface">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center gap-3 px-4 py-[13px] [&+&]:border-t [&+&]:border-hairline"
              >
                <Skeleton className="h-3 w-4" />
                <Skeleton className="h-[34px] w-[34px] rounded-full" />
                <Skeleton className="h-3 flex-1" />
                <Skeleton className="h-3 w-9" />
              </div>
            ))}
          </div>
        ) : alone ? (
          <NoFriendsCard me={comparison.leaderboard[0]} onFind={findFriend} />
        ) : (
          <motion.ul
            variants={staggerContainer(0.06, 0.1)}
            initial="initial"
            animate="animate"
            className="border-y border-hairline bg-surface [&>*+*]:border-t [&>*+*]:border-hairline"
          >
            {comparison.leaderboard.map((p, i) => (
              <motion.li
                key={p.id}
                variants={fadeScaleItem}
                className={cn(
                  "flex flex-wrap items-center gap-x-3 px-4 py-[13px]",
                  p.isMe && "bg-surface-2"
                )}
              >
                <span
                  className={cn(
                    "num w-4 shrink-0 text-center text-[12.5px]",
                    i < 3 ? "font-semibold text-ink-2" : "font-medium text-ink-3"
                  )}
                >
                  {i + 1}
                </span>
                <Avatar user={p} className="h-[34px] w-[34px]" />
                {/* The name wraps to two lines, then an ellipsis; "You" sits
                    beside it and never shrinks (ADR 0035). */}
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <span className="line-clamp-2 min-w-0 break-words text-[15px] font-medium tracking-[-0.01em]">
                    {p.username}
                  </span>
                  {p.isMe && (
                    <span className="shrink-0 text-xs font-medium text-ink-3">You</span>
                  )}
                </span>
                {/* Green here is the one it's allowed to be: money kept. */}
                <span
                  className={cn(
                    "num shrink-0 text-[15px] font-medium text-positive",
                    // Your row has no Remove control; this margin is its width
                    // (44px, measured: its 12px overhang and the row's 12px gap
                    // cancel), so every
                    // rate stands in one column. A margin, not an empty box: at
                    // large text an empty box wraps onto a line of its own.
                    p.isMe && "mr-11"
                  )}
                  data-rate-column={p.isMe ? "own" : undefined}
                >
                  {p.percentageSaved}%
                </span>
                {!p.isMe && (
                  // Armed, the question and its answers take their own line:
                  // beside the name at 320px or large text there is no room.
                  // One wrapper either way, so the control keeps its focus.
                  <span
                    className={cn(
                      armedId === p.id
                        ? "-mr-3 mt-2 flex basis-full flex-wrap items-center justify-end gap-y-1"
                        : "-mr-3 ml-auto flex"
                    )}
                  >
                    {armedId === p.id && (
                      <span className="animate-fade-in line-clamp-2 basis-full text-meta text-ink-3">
                        You'll leave each other's boards.
                      </span>
                    )}
                    <ConfirmRemove
                      name={`${p.username} as a friend`}
                      armed={armedId === p.id}
                      onArm={() => setArmedId(p.id)}
                      onConfirm={() => handleRemove(p.id)}
                      onCancel={() => setArmedId(null)}
                    />
                  </span>
                )}
              </motion.li>
            ))}
          </motion.ul>
        )}
      </section>
    </PageWrapper>
  );
}

/**
 * With nobody added, a board would be one row, so your rate stands alone with
 * the one thing to do about it. Someone with nothing finished yet reads 0%,
 * as the board scores them.
 */
function NoFriendsCard({ me, onFind }) {
  return (
    <motion.div variants={fadeUp} initial="initial" animate="animate">
      <Card className="px-4 py-6 text-center">
        <p className="num text-[36px] font-semibold leading-none text-positive">
          {me.percentageSaved}%
        </p>
        <p className="mt-2 text-[13px] text-ink-3">Your Savings Rate So Far</p>
        <p className="mt-3 text-[13px] text-ink-2">Add a friend to see how it compares.</p>
        <Button className="mt-4" onClick={onFind}>
          Find a Friend
        </Button>
      </Card>
    </motion.div>
  );
}

/** An overline-labelled group of rows in one card. */
function ListSection({ label, children, ...rest }) {
  return (
    <motion.section
      {...rest}
      variants={fadeUp}
      initial="initial"
      animate="animate"
      className="mt-6"
    >
      <h2 className="mb-2.5 px-0.5 text-overline text-ink-3">{label}</h2>
      <Card className="overflow-hidden">{children}</Card>
    </motion.section>
  );
}

/** A row's trailing status word — not an action, so it isn't a button. */
function RowNote({ children }) {
  return <span className="shrink-0 text-meta text-ink-3">{children}</span>;
}

/**
 * The compact 30px action pill these rows use. Smaller than the app's standard
 * 46px Button, which would dominate a 56px row. The button around it is 44px
 * tall (the tap floor); the negative margin keeps the row its old height.
 */
function PillButton({ children, variant, ...props }) {
  return (
    <button
      type="button"
      {...props}
      className="group -my-[7px] flex h-11 min-w-11 shrink-0 items-center focus-visible:outline-none"
    >
      <span
        className={cn(
          "flex h-[30px] items-center gap-1 rounded-[9px] px-2.5 text-[12.5px]",
          "transition-colors duration-base ease-out",
          "group-focus-visible:ring-2 group-focus-visible:ring-ring",
          variant === "outline"
            ? "border border-hairline-strong font-medium text-ink-2 group-hover:bg-surface-2 group-active:bg-surface-3"
            : "bg-ink font-semibold text-surface group-hover:bg-ink-2 group-active:bg-ink-2"
        )}
      >
        {children}
      </span>
    </button>
  );
}
