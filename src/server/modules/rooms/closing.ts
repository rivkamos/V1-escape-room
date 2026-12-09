import type pg from "pg";
import type { Clock, TimerHandle } from "../../clock";
import type { Hub } from "../../ws/hub";
import type { RoomClosedFrame } from "../../../shared/rooms";
import { emptyRoom } from "./channels";

/**
 * The 24-hour close: a room with no player activity (`rooms.last_activity_at`, set by `touchRoom`)
 * for 24 hours or more is closed (status `closed`), which frees its code for a new room.
 *
 * The server may sleep (Render's free plan stops it when idle), so no in-memory timer is the source
 * of truth. A room is closed by whichever comes first:
 * - a lookup of its code (HTTP join, GET, `room_join`): `closeRoomIfIdle`;
 * - a sweep: one when the server starts, then one whenever the next room falls due (`startClosingSweeps`).
 * Everyone connected to a room that closes gets `room_closed` and leaves the room.
 */

/** A room closes after this long without player activity. */
export const ROOM_IDLE_LIMIT_MS = 24 * 60 * 60_000;

/** Longest wait between sweeps, so a timer that fires late or a missed due time cannot leave a room open for long. */
const MAX_SWEEP_GAP_MS = 60 * 60_000;

/** Shortest wait between sweeps, so a failing database cannot make the sweep spin. */
const MIN_SWEEP_GAP_MS = 1000;

export interface ClosingDeps {
  db: pg.Pool;
  clock: Clock;
  hub: Hub;
}

/**
 * Closes the active room with `code` if it has been idle for 24 hours or more. Lookups call this
 * before they read the room, so a stale room answers `room_closed` even when no sweep has run.
 */
export async function closeRoomIfIdle(deps: ClosingDeps, code: string): Promise<void> {
  await closeIdleRooms(deps, code);
}

/** Sweeps now (at startup), then again each time the next room falls due. `stop` cancels the next sweep. */
export async function startClosingSweeps(deps: ClosingDeps): Promise<{ stop(): void }> {
  const { db, clock } = deps;
  let timer: TimerHandle | undefined;
  let stopped = false;

  async function sweep(): Promise<void> {
    timer = undefined;
    try {
      await closeIdleRooms(deps);
    } catch (err) {
      console.error("closing idle rooms failed", err);
    }
    if (stopped) return;
    let delay = MAX_SWEEP_GAP_MS;
    try {
      const { rows } = await db.query<{ oldest: Date | null }>(
        "SELECT min(last_activity_at) AS oldest FROM rooms WHERE status <> 'closed'",
      );
      const oldest = rows[0]?.oldest;
      if (oldest) delay = oldest.getTime() + ROOM_IDLE_LIMIT_MS - clock.now().getTime();
    } catch (err) {
      console.error("scheduling the next idle-room sweep failed", err);
    }
    // Rooms opened or touched later fall due later, so the oldest active room sets the next sweep.
    if (!stopped) timer = clock.setTimeout(sweep, Math.min(Math.max(delay, MIN_SWEEP_GAP_MS), MAX_SWEEP_GAP_MS));
  }

  await sweep();
  return {
    stop() {
      stopped = true;
      if (timer) clock.clearTimeout(timer);
    },
  };
}

/** Closes every idle active room (or only the one with `code`) and tells its connections. */
async function closeIdleRooms({ db, clock, hub }: ClosingDeps, code?: string): Promise<void> {
  const cutoff = new Date(clock.now().getTime() - ROOM_IDLE_LIMIT_MS);
  const { rows } = await db.query<{ id: string }>(
    `UPDATE rooms SET status = 'closed'
     WHERE status <> 'closed' AND last_activity_at <= $1 AND ($2::text IS NULL OR code = $2)
     RETURNING id`,
    [cutoff, code ?? null],
  );
  const frame: RoomClosedFrame = { type: "room_closed" };
  for (const { id } of rows) emptyRoom(hub, id, frame);
}
