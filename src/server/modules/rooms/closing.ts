import type { Clock, TimerHandle } from "../../clock";
import type { RoomClosedFrame } from "../../../shared/rooms";
import { emptyRoom } from "./channels";
import type { RoomDeps } from "./service";

/**
 * The 24-hour close: a room with no player activity (`rooms.last_activity_at`, set by `touchRoom`)
 * for 24 hours or more is closed (status `closed`), which frees its code for a new room.
 *
 * The server may sleep (Render's free plan stops it when idle), so no in-memory timer is the source
 * of truth. A room is closed by whichever comes first:
 * - a lookup of its code (HTTP join, GET, `room_join`): `closeIdleRooms(deps, code)`;
 * - a sweep: one when the server starts, then one whenever the next room falls due (`startClosingSweeps`).
 * Everyone connected to a room that closes gets `room_closed` and leaves the room. `touchRoom`
 * refuses a room that is closed or already idle for 24 hours, so activity never revives one.
 */

/** A room closes after this long without player activity. */
export const ROOM_IDLE_LIMIT_MS = 24 * 60 * 60_000;

/** Longest wait between sweeps, so a timer that fires late or a missed due time cannot leave a room open for long. */
const MAX_SWEEP_GAP_MS = 60 * 60_000;

/** Shortest wait between sweeps, so a failing database cannot make the sweep spin. */
const MIN_SWEEP_GAP_MS = 1000;

/** The running sweeps; `stop` cancels the next one and waits for one in progress. */
export interface ClosingSweeps {
  stop(): Promise<void>;
}

/** A room whose last activity is at or before this instant has been idle for 24 hours or more. */
export function idleCutoff(clock: Clock): Date {
  return new Date(clock.now().getTime() - ROOM_IDLE_LIMIT_MS);
}

/**
 * Closes every active room idle for 24 hours or more (or only the one with `code`) and tells its
 * connections. Lookups call it with the code before they read the room, so a stale room answers
 * `room_closed` even when no sweep has run.
 */
export async function closeIdleRooms({ db, clock, hub }: RoomDeps, code?: string): Promise<void> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE rooms SET status = 'closed'
     WHERE status <> 'closed' AND last_activity_at <= $1 AND ($2::text IS NULL OR code = $2)
     RETURNING id`,
    [idleCutoff(clock), code ?? null],
  );
  const frame: RoomClosedFrame = { type: "room_closed" };
  for (const { id } of rows) emptyRoom(hub, id, frame);
}

/** Sweeps now (at startup), then again each time the next room falls due. */
export async function startClosingSweeps(deps: RoomDeps): Promise<ClosingSweeps> {
  const { db, clock } = deps;
  let timer: TimerHandle | undefined;
  let running: Promise<void> | undefined;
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
    if (!stopped) timer = clock.setTimeout(run, Math.min(Math.max(delay, MIN_SWEEP_GAP_MS), MAX_SWEEP_GAP_MS));
  }

  function run(): Promise<void> {
    running = sweep().finally(() => {
      running = undefined;
    });
    return running;
  }

  await run();
  return {
    async stop() {
      stopped = true;
      if (timer) clock.clearTimeout(timer);
      await running;
    },
  };
}
