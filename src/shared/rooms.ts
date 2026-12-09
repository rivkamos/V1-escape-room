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
  /** The shared 45-minute game clock (issue #6). */
  clock: GameClockView;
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

/** The game clock counts down from 45 minutes; past that the game goes on and a finish is late. */
export const GAME_DURATION_MS = 45 * 60_000;

/**
 * The room's shared game clock (issue #6), as the server measured it when it sent this view. Browsers
 * count on locally from `elapsedMs` (no tick is pushed), so every player sees the same time.
 *
 * - Before the journey starts: `startedAt` and `elapsedMs` are null.
 * - While playing: `elapsedMs` is the game time at `serverNow`; past `durationMs` it is overtime.
 * - Once the room finished (`RoomView.status` is `finished`): the clock stops; `elapsedMs` is the total
 *   time and `late` says whether the room got out after 45 minutes ("יצאתם באיחור").
 */
export interface GameClockView {
  /** 2,700,000 (45 minutes). */
  durationMs: number;
  /** When the journey started (ISO), set once by the first `room_start`; null before. */
  startedAt: string | null;
  /** When the room solved its last puzzle (ISO); null until then. */
  finishedAt: string | null;
  /** The server's time when it made this view (ISO). */
  serverNow: string;
  /** Game time in ms at `serverNow` (the total time once finished); null before the start. */
  elapsedMs: number | null;
  /** More than 45 minutes went by (overtime now, or the room finished late). Exactly 45:00 is in time. */
  late: boolean;
}

/** WebSocket `room_start` (client → server): starts the journey and its clock for the whole room. Idempotent. */
export type RoomStartFrame = { type: "room_start" };
