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
 * The puzzle at `position` (0-based) in the game's fixed order, or undefined past the end.
 *
 * The game is every approved puzzle of an implemented type, by zone, then order within the zone.
 * Drafts and rejected puzzles never load, so editing content in the database (admin screen)
 * changes the game without a code change.
 */
export async function puzzleAtPosition(db: pg.Pool, position: number): Promise<Puzzle | undefined> {
  const { rows } = await db.query<PuzzleRow>(
    `SELECT * FROM puzzles
     WHERE status = 'approved' AND interaction_type = ANY($1)
     ORDER BY zone, sort_order, created_at, id
     OFFSET $2 LIMIT 1`,
    [implementedTypes, position],
  );
  return rows[0] && toPuzzle(rows[0]);
}

/** Records an answer in `events`: `correct_answer` or `wrong_attempt` (read later by stats). */
export async function recordAnswer(
  db: pg.Pool,
  event: { roomId: string; playerId: string; puzzleId: string; correct: boolean; at: Date },
): Promise<void> {
  await db.query("INSERT INTO events (room_id, player_id, puzzle_id, type, created_at) VALUES ($1, $2, $3, $4, $5)", [
    event.roomId,
    event.playerId,
    event.puzzleId,
    event.correct ? "correct_answer" : "wrong_attempt",
    event.at,
  ]);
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
