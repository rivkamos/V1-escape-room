import type { AppContext, ModuleFactory } from "../../module";
import type { Connection } from "../../ws/hub";
import type { RoomStateFrame, RoomUpdatedFrame, RoomView } from "../../../shared/rooms";
import { enterRoom, exitRoom, isOnline, publishToRoom, requireRoomMember, roomMember } from "./channels";
import { startClosingSweeps, type ClosingSweeps } from "./closing";
import { startGame } from "./game-clock";
import { roomMoved } from "./moves";
import { parseBrowserId, parsePlayerInput, parseRoomJoin } from "./input";
import { createRoom, getRoomEntry, getRoomView, joinRoom, touchRoom } from "./service";

export { publishToRoom, sendToPlayer, requireRoomMember, roomMember } from "./channels";
export { touchRoom } from "./service";
export { pinCurrentPuzzle, roomPosition, roomSolves, solvePuzzle } from "./progress";
export type { RoomPosition, Solve, SolveOutcome } from "./progress";
export { gameClockView, roomClockView } from "./game-clock";
export { onRoomMoved } from "./moves";
export { idleCutoff } from "./closing";

/**
 * Rooms and game engine: create/join room, players, reconnect, progression, game clock, 24h closing.
 *
 * HTTP:
 * - `POST /api/rooms` `{ nickname, browserId }` → 201 `RoomEntry`
 * - `POST /api/rooms/:code/join` `{ nickname, browserId }` → 200 `RoomEntry` (same browser again: its existing player)
 * - `GET /api/rooms/:code?browserId=` → 200 `RoomEntry` for a browser already in the room (never joins); else 403 not_in_room
 *
 * WebSocket (after joining over HTTP):
 * - `room_join` `{ code, browserId }` → `room_state` (full state) to this connection; `room_updated` to the rest of the room
 * - when a player's last connection closes → `room_updated` to the room (the player is now offline)
 * - 24 hours after the last activity (see ./closing.ts) → `room_closed` to the room, whose connections leave it
 * - `room_start` `{}` → starts the journey and the shared 45-minute clock (./game-clock.ts), once:
 *   `room_updated` to the whole room (`room.clock.startedAt` set). Again, or after the finish: the
 *   current `room_updated` to that connection only.
 *
 * Errors: joining, getting or `room_join` of a closed room → 410 / error `room_closed`.
 *
 * Progression state (./progress.ts): the room's current puzzle (a stable puzzle id), since when it is on
 * it, its solves (one `correct_answer` event per puzzle: solver and time) and `solvePuzzle`, which
 * credits a solve and moves the room on atomically; after the last puzzle the room is `finished`
 * (`finished_at` set). The puzzles module drives it (puzzle order and content live there).
 *
 * Wire types: src/shared/rooms.ts. Server push for other modules: ./channels.ts, `publishRoomUpdated`.
 */
export const roomsModule: ModuleFactory = (ctx) => {
  const { db, hub } = ctx;
  let sweeps: ClosingSweeps | undefined;

  /** Takes the connection out of its room; tells the room when that was the player's last connection. */
  async function leaveRoom(conn: Connection): Promise<void> {
    const member = exitRoom(hub, conn);
    if (member && !isOnline(hub, member.playerId)) await publishRoomUpdated(ctx, member.roomId);
  }

  return {
    name: "rooms",
    routes: [
      {
        method: "POST",
        path: "/api/rooms",
        async handler(req) {
          return { status: 201, body: await createRoom(ctx, parsePlayerInput(req.body)) };
        },
      },
      {
        method: "POST",
        path: "/api/rooms/:code/join",
        async handler(req) {
          return { body: await joinRoom(ctx, req.params.code!, parsePlayerInput(req.body)) };
        },
      },
      {
        method: "GET",
        path: "/api/rooms/:code",
        async handler(req) {
          return { body: await getRoomEntry(ctx, req.params.code!, parseBrowserId(req.query.get("browserId"))).then(toEntry) };
        },
      },
    ],
    ws: {
      async room_join(conn, message) {
        const { code, browserId } = parseRoomJoin(message);
        const entry = await getRoomEntry(ctx, code, browserId);
        const member = { roomId: entry.roomId, playerId: entry.player.id, code: entry.room.code };
        // Before entering: throws room_closed if a sweep closed the room since the lookup.
        await touchRoom(db, ctx.clock, member.roomId);
        // Joining the room this connection is already in must not flash the player offline.
        if (roomMember(conn)?.playerId !== member.playerId) {
          await leaveRoom(conn);
          enterRoom(hub, conn, member);
        }
        const room = await publishRoomUpdated(ctx, member.roomId, { except: conn });
        const frame: RoomStateFrame = { type: "room_state", room, player: { ...entry.player, online: true } };
        conn.send(frame);
        await ctx.roomJoined(conn, member);
      },
      async room_start(conn) {
        const { roomId } = requireRoomMember(conn);
        await touchRoom(db, ctx.clock, roomId);
        if (await startGame(db, ctx.clock, roomId)) {
          await roomMoved(db, roomId);
          await publishRoomUpdated(ctx, roomId);
        } else {
          // Already started (or finished): this browser may have missed it, so it gets the current view.
          const frame: RoomUpdatedFrame = { type: "room_updated", room: await getRoomView(ctx, roomId) };
          conn.send(frame);
        }
      },
    },
    async start() {
      sweeps = await startClosingSweeps(ctx);
    },
    async stop() {
      await sweeps?.stop();
    },
    async onDisconnect(conn) {
      await leaveRoom(conn);
    },
  };
};

/**
 * Tells everyone in the room (but `except`) the room's current view. Other modules call it when they
 * change something the view shows (e.g. the room's status when the game finishes).
 */
export async function publishRoomUpdated(
  deps: Pick<AppContext, "db" | "hub" | "clock">,
  roomId: string,
  options: { except?: Connection } = {},
): Promise<RoomView> {
  const room = await getRoomView(deps, roomId);
  const frame: RoomUpdatedFrame = { type: "room_updated", room };
  publishToRoom(deps.hub, roomId, frame, options);
  return room;
}

/** Drops server-only fields from a room entry before it goes over HTTP. */
function toEntry({ room, player }: Awaited<ReturnType<typeof getRoomEntry>>) {
  return { room, player };
}
