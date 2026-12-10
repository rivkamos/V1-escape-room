import type pg from "pg";
import type { Clock } from "../../clock";
import { GAME_DURATION_MS } from "../../../shared/rooms";
import type { PuzzleStats } from "../../../shared/stats";

/**
 * A puzzle's measured average replaces the admin's estimate once this many rooms solved it (spec:
 * "the average time updates after about 20 finished games"). One room's solve of the puzzle is one
 * sample, whether or not that room went on to finish the whole game: the time it spent on this puzzle
 * is complete either way.
 */
export const MIN_SAMPLES = 20;

/**
 * A sample counts at most this long (the 45-minute game): a room that left a puzzle open overnight
 * must not push the automatic hint back for every room after it.
 */
export const MAX_SAMPLE_SECONDS = GAME_DURATION_MS / 1000;

/**
 * Every puzzle's samples and hint use, from the solve and hint events. A sample is one room's solve
 * (its `correct_answer` event) and runs from when the puzzle became the room's current one to the
 * solve: the room's previous solve, else its game start, else its creation (as `roomPosition` in
 * modules/rooms). A game start at or after the first solve (a room that solved without pressing start,
 * whose clock the solve started) counts from the room's creation instead.
 * Each sample is capped at MAX_SAMPLE_SECONDS. With a puzzle id, only the rooms that solved it are read.
 * Hint rates are over those same solving rooms: which levels each opened on the puzzle.
 */
const STATS_SQL = `
  WITH solves AS (
    SELECT e.room_id, e.puzzle_id, e.created_at AS solved_at,
      COALESCE(
        LAG(e.created_at) OVER (PARTITION BY e.room_id ORDER BY e.created_at, e.id),
        CASE WHEN r.game_started_at < e.created_at THEN r.game_started_at END,
        r.created_at) AS started_at
    FROM events e JOIN rooms r ON r.id = e.room_id
    WHERE e.type = 'correct_answer'
      AND ($1::uuid IS NULL OR e.room_id IN (
        SELECT room_id FROM events WHERE type = 'correct_answer' AND puzzle_id = $1))
  ), samples AS (
    SELECT s.puzzle_id,
      LEAST(EXTRACT(EPOCH FROM s.solved_at - s.started_at)::float8, $2) AS seconds,
      h.top_level, COALESCE(h.auto, false) AS auto
    FROM solves s
    LEFT JOIN LATERAL (
      SELECT max(hint_level) AS top_level, bool_or(type = 'auto_hint') AS auto
      FROM events
      WHERE room_id = s.room_id AND puzzle_id = s.puzzle_id AND type IN ('manual_hint', 'auto_hint')
    ) h ON true
    WHERE s.puzzle_id IS NOT NULL
  )
  SELECT p.id, p.title, p.zone, p.sort_order, p.status, p.estimated_seconds,
    count(sm.puzzle_id)::int AS samples,
    avg(sm.seconds)::float8 AS measured_seconds,
    count(*) FILTER (WHERE sm.top_level >= 1)::int AS small,
    count(*) FILTER (WHERE sm.top_level >= 2)::int AS big,
    count(*) FILTER (WHERE sm.top_level >= 3)::int AS solution,
    count(*) FILTER (WHERE sm.auto)::int AS auto
  FROM puzzles p LEFT JOIN samples sm ON sm.puzzle_id = p.id
  WHERE $1::uuid IS NULL OR p.id = $1
  GROUP BY p.id
  ORDER BY p.is_exit_puzzle, p.zone, p.sort_order, p.created_at, p.id`;

interface StatsRow {
  id: string;
  title: string;
  zone: number;
  sort_order: number;
  status: PuzzleStats["status"];
  estimated_seconds: number;
  samples: number;
  measured_seconds: number | null;
  small: number;
  big: number;
  solution: number;
  auto: number;
}

/** Statistics of every puzzle (whatever its status), in game order. */
export async function allPuzzleStats(db: pg.Pool): Promise<PuzzleStats[]> {
  const { rows } = await db.query<StatsRow>(STATS_SQL, [null, MAX_SAMPLE_SECONDS]);
  return rows.map(toStats);
}

/** Statistics of one puzzle, or undefined if there is no such puzzle. */
export async function puzzleStats(db: pg.Pool, puzzleId: string): Promise<PuzzleStats | undefined> {
  const { rows } = await db.query<StatsRow>(STATS_SQL, [puzzleId, MAX_SAMPLE_SECONDS]);
  return rows[0] && toStats(rows[0]);
}

/**
 * Rewrites the `puzzle_stats` table from the events, so the statistics can be read in the database
 * (Neon) without an admin screen: `avg_seconds` is the average the game uses, `games_counted` the
 * samples, `hint_rate` the share of solving rooms that opened any hint (= the small-hint rate, as
 * hints open in order).
 */
export async function refreshStatsTable(db: pg.Pool, clock: Clock): Promise<void> {
  const stats = await allPuzzleStats(db);
  if (stats.length === 0) return;
  await db.query(
    `INSERT INTO puzzle_stats (puzzle_id, avg_seconds, games_counted, hint_rate, updated_at)
     SELECT u.*, $5::timestamptz FROM unnest($1::uuid[], $2::float8[], $3::int[], $4::float8[]) AS u
     ON CONFLICT (puzzle_id) DO UPDATE SET avg_seconds = EXCLUDED.avg_seconds,
       games_counted = EXCLUDED.games_counted, hint_rate = EXCLUDED.hint_rate, updated_at = EXCLUDED.updated_at`,
    [
      stats.map((s) => s.puzzleId),
      stats.map((s) => s.averageSeconds),
      stats.map((s) => s.samples),
      stats.map((s) => s.hintRates?.small ?? 0),
      clock.now(),
    ],
  );
}

function toStats(row: StatsRow): PuzzleStats {
  const measured = row.samples > 0 ? row.measured_seconds : null;
  const useMeasured = measured !== null && row.samples >= MIN_SAMPLES;
  const averageSeconds = useMeasured ? measured : row.estimated_seconds;
  const rate = (n: number) => n / row.samples;
  return {
    puzzleId: row.id,
    title: row.title,
    zone: row.zone,
    order: row.sort_order,
    status: row.status,
    estimatedSeconds: row.estimated_seconds,
    samples: row.samples,
    measuredSeconds: measured,
    averageSeconds,
    averageSource: useMeasured ? "measured" : "estimate",
    autoHintAfterSeconds: averageSeconds / 2,
    hintRates:
      row.samples > 0
        ? { small: rate(row.small), big: rate(row.big), solution: rate(row.solution), auto: rate(row.auto) }
        : null,
  };
}
