// What the server would send the story student, worked out by the backend's own
// notification code. The video's banners say this and nothing else.
import { DAILY_REMINDER_PAYLOAD } from "../../backend/jobs/dailyReminder.js";
import { runMorningBudget } from "../../backend/jobs/morningBudget.js";
import PushSubscription from "../../backend/models/PushSubscription.js";

// 08:00 in Singapore on D+1.
const MORNING = "2027-01-20T00:00:00.000Z";
const words = ({ title, body }) => ({ title, body });

export async function storyNotifications(student) {
  // The job only reaches someone with a device asking for it. The dry run sends nothing.
  await PushSubscription.updateOne(
    { userId: student._id },
    { $set: { "types.morningBudget": true }, $setOnInsert: { endpoint: "https://push.invalid/story", keys: { p256dh: "story", auth: "story" } } },
    { upsert: true }
  );
  const { messages } = await runMorningBudget(new Date(MORNING), { dryRun: true, userIds: [student._id] });
  if (messages.length !== 1) throw new Error("the morning-budget job has no message for the story student");
  return { morning: words(messages[0]), night: words(DAILY_REMINDER_PAYLOAD) };
}
