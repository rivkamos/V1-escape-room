/**
 * Wire types of the rooms API (`POST /api/rooms`, `POST /api/rooms/:code/join`), shared by server and browser.
 * Keep this file free of Node/browser-only imports.
 */

/** Most players a room holds. */
export const MAX_PLAYERS = 8;

/** Longest nickname, in characters (code points). */
export const MAX_NICKNAME_LENGTH = 20;

/** A player as everyone in the room sees it. Browser ids are never sent to clients. */
export interface PlayerView {
  id: string;
  nickname: string;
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

/** Response of both create (201) and join (200): the room, and which of its players the caller is. */
export interface RoomEntry {
  room: RoomView;
  player: PlayerView;
}
