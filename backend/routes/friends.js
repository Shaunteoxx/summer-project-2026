import express from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  searchUsers,
  sendRequest,
  getRequests,
  acceptRequest,
  declineRequest,
  getFriends,
  removeFriend,
  getComparison,
} from "../controllers/friendController.js";

const router = express.Router();

router.use(requireAuth);

// ADR 0006: a demo is an anonymous, throwaway identity, so Friends is closed to
// it whole: no search, no requests, no leaderboard.
router.use((req, res, next) => {
  if (req.user?.isDemo) {
    return res.status(403).json({ message: "Friends isn't available in the demo.", demo: true });
  }
  next();
});

router.get("/", asyncHandler(getFriends));
router.get("/search", asyncHandler(searchUsers));
router.get("/requests", asyncHandler(getRequests));
router.get("/comparison", asyncHandler(getComparison));
router.post("/request/:id", asyncHandler(sendRequest));
router.post("/accept/:id", asyncHandler(acceptRequest));
router.post("/decline/:id", asyncHandler(declineRequest));
router.delete("/:id", asyncHandler(removeFriend));

export default router;
