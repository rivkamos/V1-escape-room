import type { ModuleFactory } from "../../module";
import type { Connection } from "../../ws/hub";
import { enterRoom, exitRoom, isOnline, publishToRoom } from "./channels";
import { parseBrowserId, parsePlayerInput, parseRoomJoin } from "./input";
import { createRoom, getRoomEntry, getRoomView, joinRoom, touchRoom } from "./service";

export { publishToRoom, sendToPlayer, requireRoomMember, roomMember } from "./channels";
export { touchRoom } from "./service";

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
 *
 * Wire types: src/shared/rooms.ts. Server push for other modules: ./channels.ts.
 */
export const roomsModule: ModuleFactory = (ctx) => {
  const { db, hub } = ctx;

  /** Tells everyone in the room (but `except`) the room's current view. */
  async function publishRoomUpdated(roomId: string, options: { except?: Connection } = {}) {
    const room = await getRoomView(ctx, roomId);
    publishToRoom(hub, roomId, { type: "room_updated", room }, options);
    return room;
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
        const previous = exitRoom(hub, conn);
        if (previous && !isOnline(hub, previous.playerId)) await publishRoomUpdated(previous.roomId);

        const member = { roomId: entry.roomId, playerId: entry.player.id, code: entry.room.code };
        enterRoom(hub, conn, member);
        await touchRoom(db, ctx.clock, member.roomId);
        const room = await publishRoomUpdated(member.roomId, { except: conn });
        conn.send({ type: "room_state", room, player: { ...entry.player, online: true } });
        await ctx.roomJoined(conn, member);
      },
    },
    async onDisconnect(conn) {
      // The hub has already removed the connection from its channels.
      const member = exitRoom(hub, conn);
      if (member && !isOnline(hub, member.playerId)) await publishRoomUpdated(member.roomId);
    },
  };
};

/** Drops server-only fields from a room entry before it goes over HTTP. */
function toEntry({ room, player }: Awaited<ReturnType<typeof getRoomEntry>>) {
  return { room, player };
}
