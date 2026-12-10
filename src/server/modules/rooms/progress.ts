import type pg from "pg";
import type { Clock } from "../../clock";
import { inTransaction } from "../../db/transaction";
import { AppError } from "../../errors";
import { roomMoved } from "./moves";

/**
 * Where a room is in the game (issue #5): its current puzzle and the puzzles it has solved.
 *
 * - `rooms.current_puzzle_id` is a stable reference to the puzzle the room is on (not a position in
 *   the puzzle order), so approving, unapproving or reordering puzzles mid-game does not move a room.
 *   The puzzles module decides which puzzle that is (`currentPuzzle`), and pins it here.
 * - A solve is the room's single `correct_answer` event for a puzzle (unique index): it names the
 *   solver and the time. `solvePuzzle` records it and moves the room on in one transaction.
 *
 * This file knows nothing about puzzle content or order: the puzzles module passes the game order in.
 */

/** A pool or a client inside a transaction. */
type Queryable = pg.Pool | pg.PoolClient;

export interface RoomPosition {
  /** The puzzle the room is on, or null before it first showed one and after it solved them all. */
  currentPuzzleId: string | null;
  /**
   * Since when the room is on its current puzzle (for automatic hints): the previous solve, else the
   * game start, else the room's creation.
   */
  currentPuzzleStartedAt: Date;
  /** The room solved every puzzle (`rooms.status` is `finished`, `rooms.finished_at` is set). */
  finished: boolean;
}

/** One puzzle a room solved: by whom and when. `playerId`/`nickname` are null only if the player row is gone. */
export interface Solve {
  puzzleId: string;
  playerId: string | null;
  nickname: string | null;
  solvedAt: Date;
}

export type SolveOutcome =
  /**
   * This answer solved the puzzle. `nextPuzzleId` is null when it was the last one (the room is finished).
   * `startedGame`: nobody had pressed start, so this solve started the game clock (the room's view changed).
   */
  | { kind: "solved"; solve: Solve; nextPuzzleId: string | null; startedGame: boolean }
  /** The room had already solved the puzzle (another player was first). Nothing was recorded. */
  | { kind: "already_solved" }
  /** The puzzle is not the room's current one and the room never solved it. */
  | { kind: "not_current" };

/** The room's current puzzle reference, since when it is on it, and whether it finished. */
export async function roomPosition(db: Queryable, roomId: string): Promise<RoomPosition> {
  const { rows } = await db.query<{ current_puzzle_id: string | null; started_at: Date; status: string }>(
    `SELECT current_puzzle_id, COALESCE(current_puzzle_started_at, game_started_at, created_at) AS started_at, status
     FROM rooms WHERE id = $1`,
    [roomId],
  );
  const row = rows[0];
  if (!row) throw new AppError(404, "room_not_found");
  return { currentPuzzleId: row.current_puzzle_id, currentPuzzleStartedAt: row.started_at, finished: row.status === "finished" };
}

/**
 * Points the room at `puzzleId`, but only if its current puzzle is still `expected` (so a pin never
 * overwrites a solve that happened meanwhile). Keeps `current_puzzle_started_at`: the room is still on
 * the same step of the game. Returns whether the pin took effect.
 */
export async function pinCurrentPuzzle(
  db: Queryable,
  roomId: string,
  expected: string | null,
  puzzleId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE rooms SET current_puzzle_id = $3
     WHERE id = $1 AND status <> 'finished' AND current_puzzle_id IS NOT DISTINCT FROM $2`,
    [roomId, expected, puzzleId],
  );
  return rowCount === 1;
}

/** The puzzles the room solved, in solve order, with the solver. */
export async function roomSolves(db: Queryable, roomId: string): Promise<Solve[]> {
  const { rows } = await db.query<{ puzzle_id: string; player_id: string | null; nickname: string | null; created_at: Date }>(
    `SELECT e.puzzle_id, e.player_id, p.nickname, e.created_at
     FROM events e LEFT JOIN players p ON p.id = e.player_id
     WHERE e.room_id = $1 AND e.type = 'correct_answer' AND e.puzzle_id IS NOT NULL
     ORDER BY e.created_at, e.id`,
    [roomId],
  );
  return rows.map((r) => ({ puzzleId: r.puzzle_id, playerId: r.player_id, nickname: r.nickname, solvedAt: r.created_at }));
}

/**
 * Credits `playerId` with solving `puzzleId` (an answer the caller already checked as correct) and
 * moves the room on to the first puzzle of `gameOrder` it has not solved, or finishes the game when
 * none is left. Atomic: the room's row lock serialises answers to one room, so when answers race the
 * first one solves and the others get `already_solved`; the room advances exactly once.
 * A solve in a room nobody started starts its game clock (./game-clock.ts), so a finished room always
 * has a start and a total time.
 * Once committed, a solve signals `roomMoved` (./moves.ts).
 */
export async function solvePuzzle(
  db: pg.Pool,
  clock: Clock,
  input: { roomId: string; playerId: string; puzzleId: string; gameOrder: readonly string[] },
): Promise<SolveOutcome> {
  const { roomId, playerId, puzzleId, gameOrder } = input;
  const now = clock.now();
  const outcome = await inTransaction<SolveOutcome>(db, async (client) => {
    const { rows } = await client.query<{ current_puzzle_id: string | null; status: string; game_started_at: Date | null }>(
      "SELECT current_puzzle_id, status, game_started_at FROM rooms WHERE id = $1 FOR UPDATE",
      [roomId],
    );
    const room = rows[0];
    if (!room) throw new AppError(404, "room_not_found");
    if (room.status === "closed") throw new AppError(410, "room_closed");
    const solved = new Set((await roomSolves(client, roomId)).map((s) => s.puzzleId));
    if (solved.has(puzzleId)) return { kind: "already_solved" };
    if (room.status !== "open" || room.current_puzzle_id !== puzzleId) return { kind: "not_current" };

    const { rows: inserted } = await client.query<{ nickname: string }>(
      `INSERT INTO events (room_id, player_id, puzzle_id, type, created_at)
       VALUES ($1, $2, $3, 'correct_answer', $4)
       RETURNING (SELECT nickname FROM players WHERE id = $2) AS nickname`,
      [roomId, playerId, puzzleId, now],
    );
    solved.add(puzzleId);
    const nextPuzzleId = gameOrder.find((id) => !solved.has(id)) ?? null;
    await client.query(
      `UPDATE rooms SET current_puzzle_id = $2, current_puzzle_started_at = $3,
         game_started_at = COALESCE(game_started_at, $3),
         status = CASE WHEN $2::uuid IS NULL THEN 'finished' ELSE status END,
         finished_at = CASE WHEN $2::uuid IS NULL THEN $3 ELSE finished_at END
       WHERE id = $1`,
      [roomId, nextPuzzleId, now],
    );
    return {
      kind: "solved",
      solve: { puzzleId, playerId, nickname: inserted[0]?.nickname ?? null, solvedAt: now },
      nextPuzzleId,
      startedGame: room.game_started_at === null,
    };
  });
  // After the commit, so listeners (the automatic hint, #8) read the room's new position.
  if (outcome.kind === "solved") await roomMoved(db, roomId);
  return outcome;
}
