/**
 * Wire types of the journey (issue #13): the end of the game (S09). Shared by server and browser.
 * Keep this file free of Node/browser-only imports.
 *
 * - server → connection `journey_summary { summary }` on every join and rejoin (null while the room is
 *   still playing), and server → whole room when the room solves its last puzzle.
 */
import type { SolveView } from "./puzzles";

/** How the room got out of the cave: what the end screen shows. No ranking, no comparison. */
export interface JourneySummary {
  /** ISO time the journey started (the shared clock's start). */
  startedAt: string;
  /** ISO time of the last solve. */
  finishedAt: string;
  /** Total game time in ms, start to finish. */
  elapsedMs: number;
  /** Got out after more than 45 minutes ("יצאתם באיחור"). Exactly 45:00 is in time. */
  late: boolean;
  /** Every puzzle the room solved, in solve order (the route's order), each with its solver. */
  solves: SolveView[];
  /**
   * Hints the room opened in the whole game: asked for by players (`manual`) and opened by the server
   * (`auto`, the automatic hint), counted apart.
   */
  hints: { manual: number; auto: number };
}

/** WebSocket `journey_summary` (server → client). `summary` is null until the room finished. */
export type JourneySummaryFrame = { type: "journey_summary"; summary: JourneySummary | null };
