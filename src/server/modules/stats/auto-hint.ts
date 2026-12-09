import type pg from "pg";
import type { Clock, TimerHandle } from "../../clock";
import { AppError } from "../../errors";
import type { Hub } from "../../ws/hub";
import { openHint } from "../hints";
import { currentPuzzle } from "../puzzles";
import { idleCutoff } from "../rooms";
import { puzzleStats } from "./repo";

/**
 * The automatic hint (issue #8; spec "רמז אוטומטי", UI-UX-SPEC ch. 07): when a room has been on a puzzle
 * for half that puzzle's average time (see ./repo.ts: measured after MIN_SAMPLES solves, else the
 * admin's estimate) without solving it, the server opens its small hint (level 1) for the whole room,
 * as `source: "auto"` with no player. One automatic hint per puzzle; the big hint and the solution
 * open only on request.
 *
 * The database decides, not the timers: `check(roomId)` reads where the room is and either opens the
 * hint (it is due) or sets one clock timer for when it will be, replacing that room's earlier timer.
 * A check runs when the room moves (a solve, the game start), when anyone (re)joins it, when its timer
 * fires, and for every eligible room at startup, which opens hints that fell due while the server slept.
 *
 * A room is eligible while it is open (not finished or closed), its game started, it is on a puzzle,
 * it was active in the last 24 hours (a room past that is about to close) and the small hint of its
 * current puzzle is not open yet (a player may have asked for it already). Opening is idempotent (the
 * unique index on hint events) and is not player activity: it never touches the room, so it never
 * keeps an abandoned room alive.
 */
export interface AutoHints {
  /** Opens the room's hint if it is due, else (re)schedules it. Never throws. */
  check(roomId: string): Promise<void>;
  /** Checks every eligible room (startup catch-up). */
  checkAll(): Promise<void>;
  /** Cancels every timer and waits for checks in progress. */
  stop(): Promise<void>;
}

/** The room's current puzzle and when its small hint is due, if the room is eligible (see above). */
interface Due {
  puzzleId: string;
  startedAt: Date;
}

const ELIGIBLE = `
  r.status = 'open' AND r.game_started_at IS NOT NULL AND r.current_puzzle_id IS NOT NULL
  AND r.last_activity_at > $1
  AND NOT EXISTS (
    SELECT 1 FROM events e
    WHERE e.room_id = r.id AND e.puzzle_id = r.current_puzzle_id AND e.hint_level = 1
      AND e.type IN ('manual_hint', 'auto_hint'))`;

export function createAutoHints({ db, clock, hub }: { db: pg.Pool; clock: Clock; hub: Hub }): AutoHints {
  const timers = new Map<string, TimerHandle>();
  /** The latest check of each room (ids never repeat), so a slower, older check never overrides a newer one. */
  const latest = new Map<string, number>();
  let lastCheckId = 0;
  const running = new Set<Promise<void>>();
  let stopped = false;

  function cancel(roomId: string): void {
    const timer = timers.get(roomId);
    if (timer) clock.clearTimeout(timer);
    timers.delete(roomId);
  }

  async function due(roomId: string): Promise<(Due & { afterMs: number }) | undefined> {
    const { rows } = await db.query<{ puzzle_id: string; started_at: Date }>(
      `SELECT r.current_puzzle_id AS puzzle_id, COALESCE(r.current_puzzle_started_at, r.game_started_at) AS started_at
       FROM rooms r WHERE r.id = $2 AND ${ELIGIBLE}`,
      [idleCutoff(clock), roomId],
    );
    const row = rows[0];
    if (!row) return undefined;
    const stats = await puzzleStats(db, row.puzzle_id);
    if (!stats) return undefined;
    return { puzzleId: row.puzzle_id, startedAt: row.started_at, afterMs: Math.round(stats.autoHintAfterSeconds * 1000) };
  }

  async function run(roomId: string): Promise<void> {
    const checkId = ++lastCheckId;
    latest.set(roomId, checkId);
    const next = await due(roomId);
    if (stopped || latest.get(roomId) !== checkId) return;
    latest.delete(roomId);
    cancel(roomId);
    if (!next) return;
    const waitMs = next.startedAt.getTime() + next.afterMs - clock.now().getTime();
    if (waitMs > 0) {
      timers.set(
        roomId,
        clock.setTimeout(() => {
          timers.delete(roomId);
          return check(roomId);
        }, waitMs),
      );
      return;
    }
    const puzzle = await currentPuzzle(db, roomId);
    if (!puzzle) return;
    // The pinned puzzle left the game (e.g. unapproved) and the room was pinned to another: schedule that one.
    // (A solve meanwhile also lands here; checking again is harmless.)
    if (puzzle.id !== next.puzzleId) return run(roomId);
    await openHint({ db, clock, hub }, { roomId, puzzle, level: 1, source: "auto", playerId: null });
  }

  function check(roomId: string): Promise<void> {
    if (stopped) return Promise.resolve();
    const work = run(roomId)
      .catch((err) => {
        // The room closed between the check and the opening: nothing to open.
        if (!(err instanceof AppError && err.code === "room_closed")) console.error("automatic hint failed", err);
      })
      .finally(() => running.delete(work));
    running.add(work);
    return work;
  }

  return {
    check,
    async checkAll() {
      const { rows } = await db.query<{ id: string }>(`SELECT r.id FROM rooms r WHERE ${ELIGIBLE}`, [idleCutoff(clock)]);
      for (const { id } of rows) await check(id);
    },
    async stop() {
      stopped = true;
      for (const roomId of [...timers.keys()]) cancel(roomId);
      await Promise.all([...running]);
    },
  };
}
