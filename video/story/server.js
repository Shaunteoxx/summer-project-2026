// The recording server: the real backend on a throwaway in-memory MongoDB, with
// the story student seeded and the server's clock pinned to the story day.
//
//   API      http://127.0.0.1:5055  (STORY_API_PORT)
//   control  http://127.0.0.1:5056  (STORY_CONTROL_PORT)
//     GET  /token           { token }  signs the story student in
//     GET  /day             { day, date, now }
//     POST /day {"day"}     "D" or "D+1", answers as GET /day
//     GET  /notifications   { morning, night }, each { title, body }; on D+1 only
//
// When both are listening, one JSON line { api, control } is printed. Every API
// answer outside 2xx is named on stderr.
import { createServer } from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { nameRefusals } from "./refusals.js";

// 10:00 in Singapore, so the UTC date the app files by is the local one too.
const DAYS = {
  D: "2027-01-19T02:00:00.000Z",
  "D+1": "2027-01-20T02:00:00.000Z",
};

if (process.env.MONGO_URI) {
  console.error(
    "Refusing to start: MONGO_URI is set. This server only uses its own in-memory database; unset it and run again."
  );
  process.exit(1);
}

// The backend's own install, so its models and this database share one mongoose.
const backendRequire = createRequire(new URL("../../backend/package.json", import.meta.url));
const { MongoMemoryServer } = backendRequire("mongodb-memory-server");
const mongo = await MongoMemoryServer.create();

Object.assign(process.env, {
  NODE_ENV: "development",
  MONGO_URI: mongo.getUri("story"),
  JWT_SECRET: "story-only-jwt-secret-at-least-32-characters",
  CLIENT_URL: "http://localhost:5173",
  SERVER_URL: "http://localhost:5000",
  GOOGLE_CLIENT_ID: "story-client-id",
  GOOGLE_CLIENT_SECRET: "story-client-secret",
  GOOGLE_CALLBACK_URL: "http://localhost:5000/api/auth/google/callback",
  VAPID_PUBLIC_KEY: "",
  VAPID_PRIVATE_KEY: "",
  CRON_SECRET: "",
  // The backend loads .env from wherever it is started. Point it at no file.
  DOTENV_CONFIG_PATH: fileURLToPath(new URL("./no.env", import.meta.url)),
});

// Pinned before the backend loads: some of it reads the date as it is imported.
let day = "D";
mock.timers.enable({ apis: ["Date"], now: Date.parse(DAYS[day]) });

const { app } = await import("../../backend/index.js");
const { connectDB } = await import("../../backend/config/db.js");
const { signToken } = await import("../../backend/middleware/auth.js");
const { seedStory } = await import("./seed.js");
const { seedFriends } = await import("./friends.js");
const { storyNotifications } = await import("./notifications.js");

await connectDB();
const student = await seedStory();
await seedFriends(student);
// Unique indexes are built in the background; wait, as a long-running app would have.
await student.constructor.init();

const listen = async (server, port) => {
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
};

const api = createServer(nameRefusals(app, console.error));

const clock = () => ({ day, date: DAYS[day].slice(0, 10), now: DAYS[day] });

const readJson = async (req) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

const control = createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const route = `${req.method} ${req.url}`;
  if (route === "GET /token") return reply(200, { token: signToken(student) });
  if (route === "GET /day") return reply(200, clock());
  if (route === "POST /day") {
    const next = (await readJson(req))?.day;
    if (typeof next !== "string" || !Object.hasOwn(DAYS, next)) return reply(400, { message: 'day must be "D" or "D+1"' });
    day = next;
    mock.timers.setTime(Date.parse(DAYS[day]));
    return reply(200, clock());
  }
  if (route === "GET /notifications") {
    // The morning job writes what is due on its day, as opening the app would,
    // so asked on D it would add D+1's entries early.
    if (day !== "D+1") return reply(409, { message: "the notifications are worked out on D+1" });
    return reply(200, await storyNotifications(student));
  }
  return reply(404, { message: "Not found" });
});

const urls = {
  api: await listen(api, Number(process.env.STORY_API_PORT ?? 5055)),
  control: await listen(control, Number(process.env.STORY_CONTROL_PORT ?? 5056)),
};

const shutdown = async () => {
  for (const server of [api, control]) {
    server.close();
    server.closeAllConnections();
  }
  await student.db.close();
  await mongo.stop();
  process.exit(0);
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

console.log(JSON.stringify(urls));
console.log(`Story server on day ${day}. Point the app at it: API_URL=${urls.api} npm run dev`);
