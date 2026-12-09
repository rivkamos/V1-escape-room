/**
 * Wire types of hints (issue #7, WebSocket only), shared by server and browser.
 * Keep this file free of Node/browser-only imports.
 *
 * Every puzzle has three hints that open in order: 1 small hint, 2 big hint, 3 full solution. An
 * opened hint is the room's, not one player's: everyone in the room sees it. A hint's text reaches
 * the browser only once the hint is open.
 *
 * - client → server `hint_request { puzzleId, level }`: open the next hint of the room's current puzzle
 * - server → whole room `hint_opened { hint }`: a hint was just opened
 * - server → one connection `hint_list { puzzleId, hints }`: the opened hints of the current puzzle,
 *   on every join and rejoin, and in answer to a request for a hint that is already open
 */

/** 1 = small hint, 2 = big hint, 3 = full solution. */
export type HintLevel = 1 | 2 | 3;
export const HINT_LEVELS: readonly HintLevel[] = [1, 2, 3];

/** `manual`: a player asked for it. `auto`: the server opened it (automatic hint, issue #8). */
export type HintSource = "manual" | "auto";

/** An opened hint as the room sees it. */
export interface OpenedHint {
  puzzleId: string;
  level: HintLevel;
  text: string;
  source: HintSource;
  /** The player who opened it; null for an automatic hint, or when the player row is gone. */
  openedBy: { id: string; nickname: string } | null;
  /** ISO timestamp from the server clock. */
  openedAt: string;
}

/** Client → server: open hint `level` of the room's current puzzle `puzzleId`. */
export type HintRequestFrame = { type: "hint_request"; puzzleId: string; level: HintLevel };

/** Server → everyone in the room: a hint was opened. */
export type HintOpenedFrame = { type: "hint_opened"; hint: OpenedHint };

/**
 * Server → one connection: every opened hint of `puzzleId`, the room's current puzzle (null when the
 * room has none), by level.
 */
export type HintListFrame = { type: "hint_list"; puzzleId: string | null; hints: OpenedHint[] };
