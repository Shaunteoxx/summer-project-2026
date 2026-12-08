import crypto from "node:crypto";
import express from "express";
import passport from "passport";
import { env } from "../config/env.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  googleCallback,
  demoLogin,
  demoSample,
  refreshSession,
  logout,
  getMe,
  updateProfile,
  deleteAccount,
} from "../controllers/authController.js";
import { getHomeStats } from "../controllers/homeController.js";
import { addCategory, removeCategory } from "../controllers/categoryController.js";
import { addAccount, removeAccount, updateAccount } from "../controllers/accountController.js";
import {
  addRecurring,
  removeRecurring,
  updateRecurring,
} from "../controllers/recurringController.js";
import { setSavings } from "../controllers/savingsController.js";
import { markTours, forgetTours } from "../controllers/tourController.js";

const router = express.Router();
const stateCookie = "bnm_oauth_state";
const cookieOptions = {
  httpOnly: true,
  secure: env.production,
  sameSite: "lax",
  maxAge: 10 * 60 * 1000,
  path: "/api/auth/google/callback",
};
const oauthFailure = `${env.clientUrl}/login?error=oauth`;
// What the app may send as its sign-in nonce. No "." (it separates the nonce
// inside the state) and nothing that would need escaping in the redirect.
const NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/;

function readCookie(req, name) {
  const entry = (req.headers.cookie || "")
    .split(";")
    .map((part) => part.trim().split("="))
    .find(([key]) => key === name);
  if (!entry) return null;
  try {
    return decodeURIComponent(entry.slice(1).join("="));
  } catch {
    // Not percent-encoding we wrote: treat it as no cookie at all.
    return null;
  }
}

// The state is a random part and the app's nonce, joined by a "." that neither
// can hold.
const buildState = (nonce) => `${crypto.randomBytes(32).toString("base64url")}.${nonce}`;
const nonceOfState = (state) => state.split(".")[1];

function validState(actual, expected) {
  if (!actual || !expected) return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// The app's nonce rides inside the state, so the cookie check covers it, and
// goes back with the token. The app takes a token only with the nonce it made,
// which stops a link carrying someone else's token from signing anyone in.
router.get("/google", (req, res, next) => {
  const { nonce } = req.query;
  if (typeof nonce !== "string" || !NONCE_RE.test(nonce)) return res.redirect(oauthFailure);
  const state = buildState(nonce);
  res.cookie(stateCookie, state, cookieOptions);
  passport.authenticate("google", {
    scope: ["profile", "email"],
    session: false,
    state,
  })(req, res, next);
});

router.get(
  "/google/callback",
  (req, res, next) => {
    const expected = readCookie(req, stateCookie);
    res.clearCookie(stateCookie, { ...cookieOptions, maxAge: undefined });
    if (!validState(req.query.state, expected)) return res.redirect(oauthFailure);
    res.locals.nonce = nonceOfState(expected);
    next();
  },
  (req, res, next) => {
    passport.authenticate("google", { session: false }, (err, user, info) => {
      if (err) return next(err);
      if (!user) {
        const reason = info?.reason === "email-taken" ? "email-taken" : "oauth";
        return res.redirect(`${env.clientUrl}/login?error=${reason}`);
      }
      req.user = user;
      next();
    })(req, res, next);
  },
  googleCallback
);

// Each call hands back a fresh sandbox, so this is the one write that needs no
// session of its own.
router.post("/demo", asyncHandler(demoLogin));
// Under /demo on purpose: it shares that path's stricter login limiter in
// index.js, which suits a request that rewrites a few hundred rows.
router.post("/demo/sample", requireAuth, asyncHandler(demoSample));
router.post("/refresh", requireAuth, refreshSession);
router.post("/logout", requireAuth, asyncHandler(logout));
router.get("/me", requireAuth, asyncHandler(getMe));
router.get("/home", requireAuth, asyncHandler(getHomeStats));
router.post("/categories", requireAuth, asyncHandler(addCategory));
router.delete("/categories/:id", requireAuth, asyncHandler(removeCategory));

router.post("/accounts", requireAuth, asyncHandler(addAccount));
router.patch("/accounts/:id", requireAuth, asyncHandler(updateAccount));
router.delete("/accounts/:id", requireAuth, asyncHandler(removeAccount));

router.post("/recurring", requireAuth, asyncHandler(addRecurring));
router.patch("/recurring/:id", requireAuth, asyncHandler(updateRecurring));
router.delete("/recurring/:id", requireAuth, asyncHandler(removeRecurring));
router.patch("/profile", requireAuth, asyncHandler(updateProfile));
router.put("/savings", requireAuth, asyncHandler(setSavings));
// Which tours have run. POST for the reset too, rather than a DELETE carrying
// a body, which some proxies strip.
router.post("/tours", requireAuth, asyncHandler(markTours));
router.post("/tours/forget", requireAuth, asyncHandler(forgetTours));
router.delete("/me", requireAuth, asyncHandler(deleteAccount));

export default router;