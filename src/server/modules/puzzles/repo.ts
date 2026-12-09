import type pg from "pg";
import type { PuzzleType } from "../../../shared/puzzles";
import type { Puzzle } from "./puzzle";
import { implementedTypes } from "./types";

interface PuzzleRow {
  id: string;
  zone: number;
  sort_order: number;
  interaction_type: PuzzleType;
  title: string;
  prompt: string;
  content: unknown;
  accepted_answers: unknown;
  hint_small: string;
  hint_big: string;
  hint_solution: string;
  estimated_seconds: number;
  explanation: string;
  sources: string;
  is_exit_puzzle: boolean;
}

/**
 * The game's fixed order: the ids of every approved puzzle of an implemented type, by zone, then
 * order within the zone. Drafts and rejected puzzles never load, so editing content in the database
 * (admin screen) changes the game without a code change.
 */
export async function gameOrder(db: pg.Pool): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM puzzles
     WHERE status = 'approved' AND interaction_type = ANY($1)
     ORDER BY zone, sort_order, created_at, id`,
    [implementedTypes],
  );
  return rows.map((r) => r.id);
}

/** The puzzle `id` if it is in the game (approved, of an implemented type), else undefined. */
export async function playablePuzzle(db: pg.Pool, id: string): Promise<Puzzle | undefined> {
  const { rows } = await db.query<PuzzleRow>(
    "SELECT * FROM puzzles WHERE id = $1 AND status = 'approved' AND interaction_type = ANY($2)",
    [id, implementedTypes],
  );
  return rows[0] && toPuzzle(rows[0]);
}

/** The puzzles with these ids, whatever their status (e.g. solved puzzles unapproved since), by id. */
export async function puzzlesById(db: pg.Pool, ids: readonly string[]): Promise<Map<string, Puzzle>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<PuzzleRow>("SELECT * FROM puzzles WHERE id = ANY($1::uuid[])", [ids]);
  return new Map(rows.map((r) => [r.id, toPuzzle(r)]));
}

/** Records a wrong answer in `events` as a `wrong_attempt` (read later by stats). Solves are recorded by `solvePuzzle` (rooms). */
export async function recordWrongAttempt(
  db: pg.Pool,
  event: { roomId: string; playerId: string; puzzleId: string; at: Date },
): Promise<void> {
  await db.query(
    "INSERT INTO events (room_id, player_id, puzzle_id, type, created_at) VALUES ($1, $2, $3, 'wrong_attempt', $4)",
    [event.roomId, event.playerId, event.puzzleId, event.at],
  );
}

function toPuzzle(row: PuzzleRow): Puzzle {
  return {
    id: row.id,
    zone: row.zone,
    order: row.sort_order,
    type: row.interaction_type,
    title: row.title,
    prompt: row.prompt,
    content: row.content,
    acceptedAnswers: row.accepted_answers,
    hints: [row.hint_small, row.hint_big, row.hint_solution],
    estimatedSeconds: row.estimated_seconds,
    explanation: row.explanation,
    sources: row.sources,
    isExitPuzzle: row.is_exit_puzzle,
  };
}
