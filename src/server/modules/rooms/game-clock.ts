import type pg from "pg";
import type { Clock } from "../../clock";
import { AppError } from "../../errors";
import { GAME_DURATION_MS, type GameClockView } from "../../../shared/rooms";

/**
 * The shared 45-minute game clock (issue #6).
 *
 * The server keeps only times: `rooms.game_started_at` (set once, by the first `room_start`, or by
 * the first solve if nobody pressed start) and `rooms.finished_at` (set by the last solve, see
 * ./progress.ts). Everything else is derived from them, so the clock needs no timers, survives the
 * server sleeping, and "finished late" is recorded by those two columns: late = more than 45 minutes
 * from start to finish. Each room view carries the clock as the server measured it (`serverNow`,
 * `elapsedMs`); browsers count on locally from there and nothing is pushed every second.
 *
 * Start rule (UI-UX-SPEC ch. 01, proposed decision "start"): a player presses "start the journey",
 * also when alone; the clock starts when the server confirms it; a later join, reconnect or second
 * press never restarts or delays it. The kit leaves start permission open; the data model has no host
 * role and a host may leave, so any player in the room may start (first press wins).
 */

/** A pool or a client inside a transaction. */
type Queryable = pg.Pool | pg.PoolClient;

/** The room columns the clock is derived from. */
export interface ClockTimes {
  game_started_at: Date | null;
  finished_at: Date | null;
}

/** The clock as the room's players see it at `now` (stopped at the finish). */
export function gameClockView(times: ClockTimes, now: Date): GameClockView {
  const { game_started_at: startedAt, finished_at: finishedAt } = times;
  const elapsedMs = startedAt ? Math.max(0, (finishedAt ?? now).getTime() - startedAt.getTime()) : null;
  return {
    durationMs: GAME_DURATION_MS,
    startedAt: startedAt?.toISOString() ?? null,
    finishedAt: finishedAt?.toISOString() ?? null,
    serverNow: now.toISOString(),
    elapsedMs,
    late: elapsedMs !== null && elapsedMs > GAME_DURATION_MS,
  };
}

/**
 * Starts the room's journey and clock now, unless it already started or the room is not open.
 * Returns whether this call started it.
 */
export async function startGame(db: Queryable, clock: Clock, roomId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "UPDATE rooms SET game_started_at = $2 WHERE id = $1 AND game_started_at IS NULL AND status = 'open'",
    [roomId, clock.now()],
  );
  return rowCount === 1;
}

/** The clock of the room `roomId` as its players see it now (e.g. the end screen's total time, #13). */
export async function roomClockView(db: Queryable, clock: Clock, roomId: string): Promise<GameClockView> {
  const { rows } = await db.query<ClockTimes>("SELECT game_started_at, finished_at FROM rooms WHERE id = $1", [roomId]);
  if (!rows[0]) throw new AppError(404, "room_not_found");
  return gameClockView(rows[0], clock.now());
}
