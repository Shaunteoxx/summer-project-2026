import express from "express";
import rateLimit from "express-rate-limit";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  getPublicKey,
  getSubscription,
  removeSubscription,
  saveSubscription,
  sendTestNotification,
} from "../controllers/pushController.js";

const router = express.Router();

// Each test fans out one outbound request per device, so it gets its own tight
// limit, keyed on the signed-in user (requireAuth runs first).
const testLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => String(req.user._id),
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  message: { message: "Too many test notifications, please try again later." },
});

router.use(requireAuth);
router.get("/key", asyncHandler(getPublicKey));
router.get("/subscription", asyncHandler(getSubscription));
router.post("/subscription", asyncHandler(saveSubscription));
router.post("/unsubscribe", asyncHandler(removeSubscription));
router.post("/test", testLimiter, asyncHandler(sendTestNotification));

export default router;
