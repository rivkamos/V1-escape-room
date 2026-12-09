import type pg from "pg";
import { inTransaction } from "../../db/transaction";
import { AppError } from "../../errors";
import type { HintLevel, HintSource } from "../../../shared/hints";

/** A pool or a client inside a transaction. */
type Queryable = pg.Pool | pg.PoolClient;

/**
 * One opening of a hint, as recorded in `events`: a `manual_hint` (a player asked) or an `auto_hint`
 * (the server opened it), with the level, the player (null for automatic hints, or once the player
 * row is gone) and the clock time. A room opens each level of a puzzle once (unique index, 0007).
 */
export interface HintOpening {
  puzzleId: string;
  level: HintLevel;
  source: HintSource;
  playerId: string | null;
  nickname: string | null;
  openedAt: Date;
}

export type OpenOutcome =
  /** This request opened the hint. */
  | { kind: "opened"; opening: HintOpening }
  /** The room had already opened this level (e.g. two players asked at once). Nothing was recorded. */
  | { kind: "already_open" }
  /** The level before it is not open yet. */
  | { kind: "locked" }
  /** The puzzle is no longer the room's current one (solved meanwhile), or the room finished. */
  | { kind: "not_current" };

const HINT_TYPES = "('manual_hint', 'auto_hint')";

interface OpeningRow {
  puzzle_id: string;
  hint_level: number;
  type: "manual_hint" | "auto_hint";
  player_id: string | null;
  nickname: string | null;
  created_at: Date;
}

/** The hints the room opened for `puzzleId`, by level. */
export async function openedHints(db: Queryable, roomId: string, puzzleId: string): Promise<HintOpening[]> {
  const { rows } = await db.query<OpeningRow>(
    `SELECT e.puzzle_id, e.hint_level, e.type, e.player_id, p.nickname, e.created_at
     FROM events e LEFT JOIN players p ON p.id = e.player_id
     WHERE e.room_id = $1 AND e.puzzle_id = $2 AND e.type IN ${HINT_TYPES}
     ORDER BY e.hint_level`,
    [roomId, puzzleId],
  );
  return rows.map(toOpening);
}

/**
 * Opens hint `level` of `puzzleId` in the room, if that is still the room's current puzzle and the
 * level before it is open. Atomic and race-safe: the room's row lock serialises hint requests (and
 * solves, which hold the same lock) per room, so two players asking at once open the hint once.
 */
export async function recordOpening(
  db: pg.Pool,
  input: { roomId: string; puzzleId: string; level: HintLevel; source: HintSource; playerId: string | null; at: Date },
): Promise<OpenOutcome> {
  const { roomId, puzzleId, level, source, playerId, at } = input;
  return inTransaction(db, async (client) => {
    const { rows } = await client.query<{ current_puzzle_id: string | null; status: string }>(
      "SELECT current_puzzle_id, status FROM rooms WHERE id = $1 FOR UPDATE",
      [roomId],
    );
    const room = rows[0];
    if (!room) throw new AppError(404, "room_not_found");
    if (room.status === "closed") throw new AppError(410, "room_closed");
    if (room.status !== "open" || room.current_puzzle_id !== puzzleId) return { kind: "not_current" };

    const open = new Set((await openedHints(client, roomId, puzzleId)).map((h) => h.level));
    if (open.has(level)) return { kind: "already_open" };
    if (level > 1 && !open.has((level - 1) as HintLevel)) return { kind: "locked" };

    const { rows: inserted } = await client.query<OpeningRow>(
      `INSERT INTO events (room_id, player_id, puzzle_id, type, hint_level, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (room_id, puzzle_id, hint_level) WHERE type IN ${HINT_TYPES} DO NOTHING
       RETURNING puzzle_id, hint_level, type, player_id, (SELECT nickname FROM players WHERE id = $2) AS nickname, created_at`,
      [roomId, playerId, puzzleId, source === "auto" ? "auto_hint" : "manual_hint", level, at],
    );
    return inserted[0] ? { kind: "opened", opening: toOpening(inserted[0]) } : { kind: "already_open" };
  });
}

/** How many hints the room opened in the whole game, manual and automatic. */
export async function countHints(db: Queryable, roomId: string): Promise<{ manual: number; auto: number; total: number }> {
  const { rows } = await db.query<{ manual: number; auto: number }>(
    `SELECT count(*) FILTER (WHERE type = 'manual_hint')::int AS manual,
            count(*) FILTER (WHERE type = 'auto_hint')::int AS auto
     FROM events WHERE room_id = $1 AND type IN ${HINT_TYPES}`,
    [roomId],
  );
  const { manual = 0, auto = 0 } = rows[0] ?? {};
  return { manual, auto, total: manual + auto };
}

function toOpening(row: OpeningRow): HintOpening {
  return {
    puzzleId: row.puzzle_id,
    level: row.hint_level as HintLevel,
    source: row.type === "auto_hint" ? "auto" : "manual",
    playerId: row.player_id,
    nickname: row.nickname,
    openedAt: row.created_at,
  };
}
