/**
 * Puzzle statistics (issue #8), as `GET /api/admin/stats` returns them. Admin only; no screen shows
 * them yet (spec: viewing statistics in the admin screen is phase 2). The same numbers are kept in the
 * `puzzle_stats` table for reading in the database (Neon).
 */

/** Where a puzzle's average time comes from: the admin's estimate until enough rooms solved it. */
export type AverageSource = "estimate" | "measured";

/** Shares (0 to 1) of the rooms that solved the puzzle which opened each hint level on it. */
export interface HintRates {
  /** Opened the small hint (level 1), by a player or automatically. Every room that opened any hint did. */
  small: number;
  /** Opened the big hint (level 2). */
  big: number;
  /** Opened the full solution (level 3). */
  solution: number;
  /** Got the small hint automatically (it opened before anyone asked for it). */
  auto: number;
}

export interface PuzzleStats {
  puzzleId: string;
  title: string;
  zone: number;
  order: number;
  status: "draft" | "approved" | "rejected";
  /** The admin's estimate, in seconds. */
  estimatedSeconds: number;
  /** Rooms that solved the puzzle: each is one measured time. */
  samples: number;
  /** The mean time from when the puzzle became the room's current one to its solve, or null with no samples. */
  measuredSeconds: number | null;
  /** The average the game uses: measured once there are `MIN_SAMPLES` samples, else the estimate. */
  averageSeconds: number;
  averageSource: AverageSource;
  /** The automatic small hint opens this long after the puzzle became current: half the average. */
  autoHintAfterSeconds: number;
  /** Null until a room solved the puzzle. */
  hintRates: HintRates | null;
}

/** `GET /api/admin/stats` response. */
export interface StatsResponse {
  /** How many solves a puzzle needs before its measured average replaces the estimate. */
  minSamples: number;
  /** Every puzzle, whatever its status, in game order (zone, order). */
  puzzles: PuzzleStats[];
}
