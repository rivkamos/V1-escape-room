import type { ModuleFactory } from "../../module";
import { parsePlayerInput } from "./input";
import { createRoom, joinRoom } from "./service";

export { normalizeRoomCode } from "./service";

/**
 * Rooms and game engine: create/join room, players, reconnect, progression, game clock, 24h closing.
 *
 * HTTP:
 * - `POST /api/rooms` `{ nickname, browserId }` → 201 `RoomEntry`
 * - `POST /api/rooms/:code/join` `{ nickname, browserId }` → 200 `RoomEntry` (same browser again: its existing player)
 */
export const roomsModule: ModuleFactory = ({ db, clock }) => ({
  name: "rooms",
  routes: [
    {
      method: "POST",
      path: "/api/rooms",
      async handler(req) {
        return { status: 201, body: await createRoom(db, clock, parsePlayerInput(req.body)) };
      },
    },
    {
      method: "POST",
      path: "/api/rooms/:code/join",
      async handler(req) {
        return { body: await joinRoom(db, clock, req.params.code!, parsePlayerInput(req.body)) };
      },
    },
  ],
  ws: {},
});
