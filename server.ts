/**
 * Production / dev entry point: one Node process serving Next.js pages, `/api/*` and the `/ws`
 * WebSocket on a single port (Render Web Service). Run with `npm run dev` or `npm start`.
 */
import next from "next";
import { createApp } from "./src/server/app";
import { systemClock } from "./src/server/clock";
import { loadConfig } from "./src/server/config";
import { createPool } from "./src/server/db/pool";
import { loadDotEnv } from "./src/server/env";

loadDotEnv();
const config = loadConfig();

const nextApp = next({ dev: !config.production, dir: import.meta.dirname });
await nextApp.prepare();

const db = createPool(config.databaseUrl);
const app = createApp({
  db,
  clock: systemClock,
  config,
  next: { handle: nextApp.getRequestHandler(), upgrade: nextApp.getUpgradeHandler() },
});

const { port } = await app.listen(config.port, "0.0.0.0");
console.log(`> Ready on http://localhost:${port} (${config.production ? "production" : "development"})`);

async function shutdown() {
  await app.close();
  await nextApp.close();
  await db.end();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
