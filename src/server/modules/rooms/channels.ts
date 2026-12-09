import { AppError } from "../../errors";
import type { RoomMember, WsMessage } from "../../module";
import type { Connection, Hub } from "../../ws/hub";

/**
 * Server push for every module: who is in which room, and how to reach them.
 *
 * A connection enters a room with `room_join` (rooms module). From then on:
 * - `publishToRoom(hub, roomId, msg)` reaches every open connection of every player in that room only;
 * - `sendToPlayer(hub, playerId, msg)` reaches every open connection (tab) of one player;
 * - `requireRoomMember(conn)` tells a WS handler which room and player the connection belongs to.
 */

const MEMBER_KEY = "rooms.member";

const roomChannel = (roomId: string) => `room:${roomId}`;
const playerChannel = (playerId: string) => `player:${playerId}`;

/** Sends `message` to everyone connected to the room (optionally not to `except`). */
export function publishToRoom(hub: Hub, roomId: string, message: WsMessage, options: { except?: Connection } = {}): void {
  hub.publish(roomChannel(roomId), message, options);
}

/** Sends `message` to every open connection of one player (e.g. "wrong answer", shown only to the sender). */
export function sendToPlayer(hub: Hub, playerId: string, message: WsMessage): void {
  hub.publish(playerChannel(playerId), message);
}

/** The room and player this connection joined with `room_join`, or undefined before that. */
export function roomMember(conn: Connection): RoomMember | undefined {
  return conn.state[MEMBER_KEY] as RoomMember | undefined;
}

/** Like `roomMember`, but throws `not_in_room` (sent as a WS error) when the connection has not joined a room. */
export function requireRoomMember(conn: Connection): RoomMember {
  const member = roomMember(conn);
  if (!member) throw new AppError(403, "not_in_room");
  return member;
}

/** A player is online while at least one of their connections is in the room. */
export function isOnline(hub: Hub, playerId: string): boolean {
  return hub.members(playerChannel(playerId)).length > 0;
}

/** Puts the connection in the room's and the player's channels. Rooms module only. */
export function enterRoom(hub: Hub, conn: Connection, member: RoomMember): void {
  conn.state[MEMBER_KEY] = member;
  hub.join(conn, roomChannel(member.roomId));
  hub.join(conn, playerChannel(member.playerId));
}

/** Takes the connection out of its room; returns the room it was in. Rooms module only. */
export function exitRoom(hub: Hub, conn: Connection): RoomMember | undefined {
  const member = roomMember(conn);
  if (!member) return undefined;
  delete conn.state[MEMBER_KEY];
  hub.leave(conn, roomChannel(member.roomId));
  hub.leave(conn, playerChannel(member.playerId));
  return member;
}

/** Sends `message` to everyone in the room, then takes all their connections out of it. Rooms module only. */
export function emptyRoom(hub: Hub, roomId: string, message: WsMessage): void {
  publishToRoom(hub, roomId, message);
  for (const conn of hub.members(roomChannel(roomId))) exitRoom(hub, conn);
}
