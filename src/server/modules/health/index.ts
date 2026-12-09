import { currentSchemaVersion } from "../../db/migrate";
import type { ModuleFactory } from "../../module";

/** Liveness + deploy check: proves the server, the database, the migrations and WebSockets work. */
export const healthModule: ModuleFactory = ({ db, clock }) => ({
  name: "health",
  routes: [
    {
      method: "GET",
      path: "/api/health",
      async handler() {
        return {
          body: {
            status: "ok",
            time: clock.now().toISOString(),
            schemaVersion: await currentSchemaVersion(db),
          },
        };
      },
    },
  ],
  ws: {
    /** `{ type: "echo", payload }` → same payload back with the server time. Used to verify WebSockets on Render. */
    echo(conn, message) {
      conn.send({ type: "echo", payload: message.payload, serverTime: clock.now().toISOString() });
    },
  },
});
