import express from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { getSignupStats, runNotificationsJob } from "../controllers/jobsController.js";

const router = express.Router();

router.post("/notifications", asyncHandler(runNotificationsJob));
router.get("/stats", asyncHandler(getSignupStats));

export default router;
