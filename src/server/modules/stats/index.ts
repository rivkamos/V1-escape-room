import type { ModuleFactory } from "../../module";
import type { StatsResponse } from "../../../shared/stats";
import { createAdminAuth } from "../admin";
import { onRoomMoved } from "../rooms";
import { createAutoHints } from "./auto-hint";
import { allPuzzleStats, MIN_SAMPLES, refreshStatsTable } from "./repo";

export { allPuzzleStats, puzzleStats, MIN_SAMPLES } from "./repo";

/**
 * Statistics and the automatic hint (issue #8).
 *
 * Statistics (./repo.ts), computed from the events:
 * - each puzzle's average time: the mean, over the rooms that solved it, of the time from when it
 *   became the room's current puzzle to the solve. The game uses it once MIN_SAMPLES (20) rooms solved
 *   the puzzle; before that it uses the admin's estimate (`puzzles.estimated_seconds`).
 * - hint rates: the share of those rooms that opened the small hint, the big hint, the full solution,
 *   and that got the small hint automatically.
 * - `GET /api/admin/stats` → `StatsResponse` (src/shared/stats.ts), with the admin's Bearer token
 *   (else `admin_unauthorized` 401, `admin_disabled` 403). No screen shows them (spec: phase 2).
 * - The `puzzle_stats` table mirrors them for reading in the database (Neon): rewritten at startup
 *   and after every solve.
 *
 * Automatic hint (./auto-hint.ts): the small hint of the room's current puzzle opens by itself at half
 * the puzzle's average time, pushed to the room as `hint_opened` with `source: "auto"` (modules/hints).
 * Rescheduled when the room moves (solve, game start: `onRoomMoved` from modules/rooms) and on every
 * join; caught up at startup; never touches the room (server-initiated, not player activity).
 *
 * For other modules: `allPuzzleStats(db)`, `puzzleStats(db, puzzleId)`, `MIN_SAMPLES`.
 */
export const statsModule: ModuleFactory = ({ db, clock, hub, config }) => {
  const auth = createAdminAuth(config, clock);
  const autoHints = createAutoHints({ db, clock, hub });
  let unsubscribe: (() => void) | undefined;
  /**
   * Table refreshes run one after another (an older one never overwrites a newer one), not awaited by
   * the solve that asked for them; `stop` awaits the last.
   */
  let refreshes: Promise<void> = Promise.resolve();

  function refreshTable(): Promise<void> {
    refreshes = refreshes.then(() =>
      refreshStatsTable(db, clock).catch((err) => console.error("refreshing puzzle_stats failed", err)),
    );
    return refreshes;
  }

  return {
    name: "stats",
    routes: [
      {
        method: "GET",
        path: "/api/admin/stats",
        async handler(req) {
          auth.require(req);
          const body: StatsResponse = { minSamples: MIN_SAMPLES, puzzles: await allPuzzleStats(db) };
          return { body };
        },
      },
    ],
    ws: {},
    async onRoomJoin(_conn, { roomId }) {
      await autoHints.check(roomId);
    },
    async start() {
      unsubscribe = onRoomMoved(db, async (roomId) => {
        await autoHints.check(roomId);
        void refreshTable();
      });
      await refreshTable();
      await autoHints.checkAll();
    },
    async stop() {
      unsubscribe?.();
      await autoHints.stop();
      await refreshes;
    },
  };
};
