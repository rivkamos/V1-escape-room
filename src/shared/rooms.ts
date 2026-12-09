/**
 * Wire types of the rooms API, shared by server and browser:
 * `POST /api/rooms`, `POST /api/rooms/:code/join`, `GET /api/rooms/:code?browserId=`.
 * Keep this file free of Node/browser-only imports.
 */

/** Most players a room holds. */
export const MAX_PLAYERS = 8;

/** Room codes are this many upper-case letters, inclusive. */
export const MIN_CODE_LENGTH = 4;
export const MAX_CODE_LENGTH = 5;

/** Longest nickname, in characters (code points). */
export const MAX_NICKNAME_LENGTH = 20;

/** A player as everyone in the room sees it. Browser ids are never sent to clients. */
export interface PlayerView {
  id: string;
  nickname: string;
  /** Has an open WebSocket in the room right now. A player who left stays in the list, offline. */
  online: boolean;
}

export type RoomStatus = "open" | "finished" | "closed";

/** The client-safe view of a room. */
export interface RoomView {
  /** 4-5 upper-case letters. */
  code: string;
  status: RoomStatus;
  /** In join order. */
  players: PlayerView[];
}

/** Body of `POST /api/rooms` and `POST /api/rooms/:code/join`. */
export interface PlayerInput {
  nickname: string;
  /** Random id the browser generated once and keeps in localStorage. */
  browserId: string;
}

/** Response of create (201), join (200) and get (200): the room, and which of its players the caller is. */
export interface RoomEntry {
  room: RoomView;
  player: PlayerView;
}

/** WebSocket `room_state`: full state, sent to a connection on every `room_join` (first connect and reconnect). */
export type RoomStateFrame = { type: "room_state"; room: RoomView; player: PlayerView };

/** WebSocket `room_updated`: pushed to everyone in the room whenever its `RoomView` changes. */
export type RoomUpdatedFrame = { type: "room_updated"; room: RoomView };

/**
 * WebSocket `room_closed`: pushed to everyone in a room when it closes after 24 hours without
 * activity. The connections are out of the room from then on; `room_join` answers `room_closed`.
 */
export type RoomClosedFrame = { type: "room_closed" };
