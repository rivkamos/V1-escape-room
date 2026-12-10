import type pg from "pg";
import type { AdminPuzzle, AdminPuzzleInput, PuzzleStatus } from "../../../shared/admin";
import type { PuzzleType } from "../../../shared/puzzles";
import { implementedTypes } from "../puzzles/types";

interface PuzzleRow {
  id: string;
  zone: number;
  sort_order: number;
  interaction_type: PuzzleType;
  title: string;
  prompt: string;
  content: Record<string, unknown>;
  accepted_answers: unknown;
  hint_small: string;
  hint_big: string;
  hint_solution: string;
  estimated_seconds: number;
  explanation: string;
  sources: string;
  is_exit_puzzle: boolean;
  status: PuzzleStatus;
  updated_at: Date;
}

/** Every puzzle in the game's order (zone, order within it, the exit puzzle last), whatever its status. */
export async function listPuzzles(db: pg.Pool): Promise<AdminPuzzle[]> {
  const { rows } = await db.query<PuzzleRow>("SELECT * FROM puzzles ORDER BY is_exit_puzzle, zone, sort_order, created_at, id");
  return rows.map(toAdminPuzzle);
}

export async function findPuzzle(db: pg.Pool, id: string): Promise<AdminPuzzle | undefined> {
  const { rows } = await db.query<PuzzleRow>("SELECT * FROM puzzles WHERE id = $1", [id]);
  return rows[0] && toAdminPuzzle(rows[0]);
}

/** Inserts a new puzzle as a draft. */
export async function insertPuzzle(db: pg.Pool, input: AdminPuzzleInput, at: Date): Promise<AdminPuzzle> {
  const { rows } = await db.query<PuzzleRow>(
    `INSERT INTO puzzles (zone, sort_order, interaction_type, title, prompt, content, accepted_answers,
       hint_small, hint_big, hint_solution, estimated_seconds, explanation, sources, is_exit_puzzle,
       status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'draft', $15, $15)
     RETURNING *`,
    [...inputValues(input), at],
  );
  return toAdminPuzzle(rows[0]!);
}

/**
 * Inserts a content puzzle (issue #19) approved (owner's decision), unless a puzzle with this `seedKey`
 * exists: one loaded before keeps whatever the owner did with it (edited, approved or rejected). An exit
 * puzzle is inserted as a draft while another exit puzzle is approved. Returns whether it was inserted.
 */
export async function insertSeedPuzzle(
  db: pg.Pool | pg.PoolClient,
  seedKey: string,
  input: AdminPuzzleInput,
  at: Date,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `INSERT INTO puzzles (zone, sort_order, interaction_type, title, prompt, content, accepted_answers,
       hint_small, hint_big, hint_solution, estimated_seconds, explanation, sources, is_exit_puzzle,
       status, created_at, updated_at, seed_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
       -- Approved, except an exit puzzle while another exit puzzle is approved (only one may be).
       CASE WHEN $14::boolean AND EXISTS (SELECT 1 FROM puzzles WHERE status = 'approved' AND is_exit_puzzle)
         THEN 'draft' ELSE 'approved' END,
       $15, $15, $16)
     ON CONFLICT (seed_key) DO NOTHING`,
    [...inputValues(input), at, seedKey],
  );
  return rowCount === 1;
}

/** Whether the saved input differs from the stored row (in an UPDATE, the columns are the old values). */
const CHANGED = `(zone, sort_order, interaction_type, title, prompt, content, accepted_answers, hint_small,
    hint_big, hint_solution, estimated_seconds, explanation, sources, is_exit_puzzle)
  IS DISTINCT FROM ($1::smallint, $2::integer, $3::text, $4::text, $5::text, $6::jsonb, $7::jsonb, $8::text,
    $9::text, $10::text, $11::integer, $12::text, $13::text, $14::boolean)`;

/**
 * Saves an edit. Any change sends the puzzle back to draft, until it is approved again; saving it
 * unchanged keeps its status (and `updatedAt`).
 */
export async function updatePuzzle(
  db: pg.Pool,
  id: string,
  input: AdminPuzzleInput,
  at: Date,
): Promise<AdminPuzzle | undefined> {
  const { rows } = await db.query<PuzzleRow>(
    `UPDATE puzzles SET zone = $1, sort_order = $2, interaction_type = $3, title = $4, prompt = $5,
       content = $6, accepted_answers = $7, hint_small = $8, hint_big = $9, hint_solution = $10,
       estimated_seconds = $11, explanation = $12, sources = $13, is_exit_puzzle = $14,
       status = CASE WHEN ${CHANGED} THEN 'draft' ELSE status END,
       updated_at = CASE WHEN ${CHANGED} THEN $15 ELSE updated_at END
     WHERE id = $16
     RETURNING *`,
    [...inputValues(input), at, id],
  );
  return rows[0] && toAdminPuzzle(rows[0]);
}

/**
 * Approves a puzzle after `check` accepts it as stored. The row stays locked in between, so an edit
 * saved at the same moment cannot slip into the game unchecked.
 */
export async function approvePuzzle(
  db: pg.Pool,
  id: string,
  check: (puzzle: AdminPuzzle) => void,
  at: Date,
): Promise<AdminPuzzle | undefined> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<PuzzleRow>("SELECT * FROM puzzles WHERE id = $1 FOR UPDATE", [id]);
    if (!rows[0]) {
      await client.query("ROLLBACK");
      return undefined;
    }
    check(toAdminPuzzle(rows[0]));
    const updated = await client.query<PuzzleRow>(
      "UPDATE puzzles SET status = 'approved', updated_at = $2 WHERE id = $1 RETURNING *",
      [id, at],
    );
    await client.query("COMMIT");
    return toAdminPuzzle(updated.rows[0]!);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function setStatus(
  db: pg.Pool,
  id: string,
  status: PuzzleStatus,
  at: Date,
): Promise<AdminPuzzle | undefined> {
  const { rows } = await db.query<PuzzleRow>(
    "UPDATE puzzles SET status = $2, updated_at = $3 WHERE id = $1 RETURNING *",
    [id, status, at],
  );
  return rows[0] && toAdminPuzzle(rows[0]);
}

function inputValues(input: AdminPuzzleInput): unknown[] {
  return [
    input.zone,
    input.order,
    input.type,
    input.title,
    input.prompt,
    JSON.stringify(input.content),
    JSON.stringify(input.acceptedAnswers),
    ...input.hints,
    input.estimatedSeconds,
    input.explanation,
    input.sources,
    input.isExitPuzzle,
  ];
}

function toAdminPuzzle(row: PuzzleRow): AdminPuzzle {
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
    status: row.status,
    playable: implementedTypes.includes(row.interaction_type),
    updatedAt: row.updated_at.toISOString(),
  };
}
