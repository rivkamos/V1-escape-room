import type pg from "pg";
import type { Clock } from "../../clock";
import type { ModuleFactory } from "../../module";
import type { JourneySummary, JourneySummaryFrame } from "../../../shared/journey";
import { roomHintCount } from "../hints";
import { roomProgress } from "../puzzles";
import { publishToRoom, roomClockView } from "../rooms";

/**
 * The journey (issue #13): the story's fixed route through the cave's 5 zones and its end.
 *
 * The route itself is data: approved puzzles by zone and order, the exit puzzle last (puzzles'
 * `gameOrder`; one approved exit puzzle at most, migration 0009 and the admin's `exit_puzzle_taken`).
 * Solving the last puzzle of the route closes the game (`rooms.status` `finished`). Fewer approved
 * puzzles never block a game: the route is whatever is approved, in that order.
 * The story intro, the journey map and zone transitions are client-side (src/app/room/[code]/),
 * driven by `room_updated`, `puzzle_current` (`zone`, `exit`) and `puzzle_progress`.
 *
 * WebSocket (inside a room, see modules/rooms). Wire types: src/shared/journey.ts.
 * - on every `room_join` → `journey_summary { summary }` to that connection: null while the room is
 *   playing, the end screen's data once it finished (so late joiners and rejoiners get it too).
 * - when the room solves its last puzzle → `journey_summary { summary }` to the whole room, after the
 *   finished `room_updated`.
 *
 * No player actions: nothing here touches the room.
 */
export const journeyModule: ModuleFactory = ({ db, clock, hub }) => ({
  name: "journey",
  routes: [],
  ws: {},
  async onRoomJoin(conn, { roomId }) {
    const frame: JourneySummaryFrame = { type: "journey_summary", summary: await journeySummary(db, clock, roomId) };
    conn.send(frame);
  },
  async onRoomFinished(roomId) {
    const frame: JourneySummaryFrame = { type: "journey_summary", summary: await journeySummary(db, clock, roomId) };
    publishToRoom(hub, roomId, frame);
  },
});

/** The end screen's data for the room `roomId`, or null while it has not finished. */
export async function journeySummary(db: pg.Pool, clock: Clock, roomId: string): Promise<JourneySummary | null> {
  const progress = await roomProgress(db, roomId);
  if (!progress.finished) return null;
  const [roomClock, hints] = await Promise.all([roomClockView(db, clock, roomId), roomHintCount(db, roomId)]);
  // A finished room always has both times (the last solve sets them; see rooms/progress.ts).
  if (roomClock.startedAt === null || roomClock.finishedAt === null || roomClock.elapsedMs === null) return null;
  return {
    startedAt: roomClock.startedAt,
    finishedAt: roomClock.finishedAt,
    elapsedMs: roomClock.elapsedMs,
    late: roomClock.late,
    solves: progress.solved,
    hints: { manual: hints.manual, auto: hints.auto },
  };
}
