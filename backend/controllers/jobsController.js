import crypto from "node:crypto";
import { env } from "../config/env.js";
import { runNotifications } from "../jobs/index.js";
import { pushEnabled } from "../lib/push.js";
import User from "../models/User.js";

const digest = (value) => crypto.createHash("sha256").update(String(value)).digest();

// Not configured means the route doesn't exist, rather than advertising it.
// Hashing first gives equal-length buffers, so the comparison is constant-time.
// Returns true when the request was refused (the response is already sent).
function refuseWithoutCronSecret(req, res) {
  if (!env.cronSecret) {
    res.status(404).json({ message: "Not found" });
    return true;
  }
  if (!crypto.timingSafeEqual(digest(req.get("x-cron-secret") ?? ""), digest(env.cronSecret))) {
    res.status(401).json({ message: "Unauthorized" });
    return true;
  }
  return false;
}

/**
 * POST /api/jobs/notifications, header X-Cron-Secret -> send whatever is due
 * now. Called hourly by Cloud Scheduler.
 *
 * Responds only after the run finishes: Cloud Run may pause the CPU once a
 * response is sent, which would strand anything still in flight.
 */
export async function runNotificationsJob(req, res) {
  if (refuseWithoutCronSecret(req, res)) return;
  if (!pushEnabled) return res.status(503).json({ message: "Push is not configured" });

  const result = await runNotifications(new Date());
  const counts = Object.fromEntries(
    Object.entries(result).map(([type, { skipped, ...rest }]) => [type, rest])
  );
  res.json(counts);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * GET /api/jobs/stats, header X-Cron-Secret -> sign-ups in the 24 hours
 * before now (an absolute instant, so UTC by construction). Real and demo
 * sign-ups are kept apart: demos are throwaway and would flatter the figure.
 * Read by the local daily checker.
 */
export async function getSignupStats(req, res) {
  if (refuseWithoutCronSecret(req, res)) return;

  const since = new Date(Date.now() - DAY_MS);
  const [real, demo, usersReal] = await Promise.all([
    User.countDocuments({ isDemo: { $ne: true }, createdAt: { $gte: since } }),
    User.countDocuments({ isDemo: true, createdAt: { $gte: since } }),
    User.countDocuments({ isDemo: { $ne: true } }),
  ]);
  res.json({ since: since.toISOString(), signups: { real, demo }, users: { real: usersReal } });
}
