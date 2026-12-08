import { SUPPORT_EMAIL } from "@/lib/support";
import { isStandalone } from "@/lib/push";

/**
 * The coarse device a feedback email names: the kind of device and whether
 * the app is installed. Nothing finer (no OS version, no model), so the email
 * says nothing the user wouldn't say themselves (spec, story 15).
 */
export function deviceType() {
  const ua = navigator.userAgent;
  const kind = /iPhone|iPod/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : "Desktop";
  return `${kind}, ${isStandalone() ? "installed app" : "in a browser"}`;
}

/**
 * The Send Feedback link: support's address, a fixed subject, and a body with
 * the app version and the device above a blank line for the message. Encoded
 * with encodeURIComponent, since mailto reads "+" as a plus, not a space.
 */
export function feedbackMailto() {
  const body = `App version: ${import.meta.env.APP_VERSION}\nDevice: ${deviceType()}\n\n`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Broke No More feedback")}&body=${encodeURIComponent(body)}`;
}
