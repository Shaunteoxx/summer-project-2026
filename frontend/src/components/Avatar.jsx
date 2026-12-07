import { useState } from "react";
import { avatarSrc, monogramToken } from "@/lib/avatars";

const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter() : null;

/** The first whole character: an emoji or a combined letter is one, not half a surrogate pair. */
function firstCharacter(name) {
  if (!name) return "?";
  const first = segmenter
    ? segmenter.segment(name)[Symbol.iterator]().next().value?.segment
    : Array.from(name)[0];
  return (first ?? "?").toUpperCase();
}

/**
 * A user's avatar, with a fallback chain:
 * chosen animal → Google profile photo → monogram on a name-derived hue.
 *
 * The monogram is the interesting case. It used to be a grey initial, which
 * made every avatar-less user look identical on the Friends leaderboard — the
 * one screen whose whole job is telling people apart. The hue comes from the
 * username, so it's stable across sessions and devices without storing
 * anything, and it's drawn from the eight category tokens so it adds no new
 * colour to the system.
 *
 * Accepts any object with { avatar, profilePicture, username }.
 */
export default function Avatar({ user, className = "h-10 w-10" }) {
  const animal = avatarSrc(user?.avatar);
  const name = user?.username;
  // A Google photo can stop resolving (the account changed it, the link
  // expired). An empty bordered circle in a leaderboard says nothing, so it
  // gives way to the monogram.
  const [photoFailed, setPhotoFailed] = useState(false);

  if (animal) {
    return (
      <span
        className={`${className} flex items-center justify-center overflow-hidden rounded-full bg-surface-2`}
      >
        <img
          src={animal}
          alt={name ? `${name}'s avatar` : "avatar"}
          className="h-[68%] w-[68%]"
          draggable="false"
        />
      </span>
    );
  }

  if (user?.profilePicture && !photoFailed) {
    return (
      <img
        src={user.profilePicture}
        alt={name ?? "avatar"}
        onError={() => setPhotoFailed(true)}
        className={`${className} rounded-full border border-hairline object-cover`}
      />
    );
  }

  const token = monogramToken(name ?? "");
  return (
    <span
      className={`${className} flex items-center justify-center rounded-full font-semibold tracking-tight`}
      style={{
        // 16% tint of the hue behind, as every category tile uses. The letter
        // is text, so it needs 4.5:1, and the full hue on its own tint is
        // under 3:1 in light: the hue is pulled 40% toward ink, which darkens
        // it in light and lightens it in dark (worst 5.6:1 and 7.4:1).
        background: `color-mix(in srgb, hsl(var(--cat-${token})) 16%, transparent)`,
        color: `color-mix(in srgb, hsl(var(--cat-${token})) 60%, hsl(var(--ink)))`,
        // Sized from the circle, not the text around it: "0.44em" read the
        // parent's font size, so a 40px avatar in a tile drew a 9px letter.
        containerType: "size",
      }}
      aria-hidden={!name}
    >
      <span style={{ fontSize: "44cqh", lineHeight: 1 }}>
        {firstCharacter(name)}
      </span>
    </span>
  );
}
