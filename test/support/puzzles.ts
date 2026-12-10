import type { PuzzleType } from "../../src/shared/puzzles";
import type { TestServer } from "./test-server";

/**
 * Puzzle fixtures for tests of any module that needs puzzles in the game:
 *
 *   const id = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"] });
 *
 * Puzzles are content in the `puzzles` table (entered through the admin screen in production).
 * Defaults: an approved typing ("text") puzzle in zone 1, order 1.
 */
export interface PuzzleFixture {
  zone?: number;
  order?: number;
  type?: PuzzleType;
  title?: string;
  prompt?: string;
  content?: Record<string, unknown>;
  acceptedAnswers?: unknown;
  hints?: [small: string, big: string, solution: string];
  estimatedSeconds?: number;
  explanation?: string;
  sources?: string;
  status?: "draft" | "approved" | "rejected";
  /** The route's exit puzzle (issue #13). Default false. */
  exit?: boolean;
}

/** Inserts one puzzle; returns its id. */
export async function seedPuzzle(server: TestServer, fixture: PuzzleFixture = {}): Promise<string> {
  const now = server.clock.now();
  const [small, big, solution] = fixture.hints ?? ["רמז קטן", "רמז גדול", "פתרון מלא"];
  const { rows } = await server.db.query<{ id: string }>(
    `INSERT INTO puzzles (zone, sort_order, interaction_type, title, prompt, content, accepted_answers,
       hint_small, hint_big, hint_solution, estimated_seconds, explanation, sources, status, created_at, updated_at,
       is_exit_puzzle)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15, $16)
     RETURNING id`,
    [
      fixture.zone ?? 1,
      fixture.order ?? 1,
      fixture.type ?? "text",
      fixture.title ?? "חידת בדיקה",
      fixture.prompt ?? "מהי עיר הבירה?",
      JSON.stringify(fixture.content ?? {}),
      JSON.stringify(fixture.acceptedAnswers ?? ["ירושלים"]),
      small,
      big,
      solution,
      fixture.estimatedSeconds ?? 300,
      fixture.explanation ?? "הסבר",
      fixture.sources ?? "מקור",
      fixture.status ?? "approved",
      now,
      fixture.exit ?? false,
    ],
  );
  return rows[0]!.id;
}
