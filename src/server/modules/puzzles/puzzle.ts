import type { PuzzleType, PuzzleViewBase } from "../../../shared/puzzles";

/**
 * A puzzle as the server holds it: a row of `puzzles`, including server-only fields.
 * Never send a `Puzzle` to a client; send `toPublicView(puzzle)` instead.
 */
export interface Puzzle {
  id: string;
  zone: number;
  order: number;
  type: PuzzleType;
  title: string;
  prompt: string;
  /** Type-specific display data (`puzzles.content`). Each type decides what of it is public. */
  content: unknown;
  /** Server-only (`puzzles.accepted_answers`). Each type decides its shape. */
  acceptedAnswers: unknown;
  /** Small, big, full solution. Server-only until unlocked (hints module). */
  hints: [string, string, string];
  /** Initial estimate of the average solving time. */
  estimatedSeconds: number;
  /** Shown after solving (later issues). */
  explanation: string;
  sources: string;
  isExitPuzzle: boolean;
}

/** The public fields every puzzle type shares. Types add their own on top. */
export function basePublicView(puzzle: Puzzle): PuzzleViewBase {
  return { id: puzzle.id, zone: puzzle.zone, order: puzzle.order, title: puzzle.title, prompt: puzzle.prompt };
}
