import crypto from "node:crypto";
import mongoose from "mongoose";

// A note that a demo sandbox was retired to make room in a full pool (ADR 0007),
// so its visitor can be told why their demo ended instead of only being signed
// out. Keyed by a hash of the sandbox's id, not the id itself: retiring a demo
// removes every trace of it, and this note shouldn't be the one that stays.
// It lasts as long as the sandbox would have; after that the expired-demo
// answer would have applied anyway.
const retiredDemoSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
});
retiredDemoSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/** The key a retired sandbox is remembered by. */
export const retiredDemoKey = (userId) =>
  crypto.createHash("sha256").update(`retired-demo:${userId}`).digest("hex");

export default mongoose.model("RetiredDemo", retiredDemoSchema);
