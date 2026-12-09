import type { PuzzleType, PuzzleView } from "../../../../shared/puzzles";
import type { Puzzle } from "../puzzle";
import { textPuzzle } from "./text";
import { interactivePuzzle } from "./interactive";
import { imageClickPuzzle } from "./image-click";
import { choicePuzzle } from "./choice";
import { orderPuzzle } from "./order";

/**
 * One interaction type of puzzle. To add a type, write a definition next to
 * `text.ts`, register it below, add its view to `PuzzleView` (src/shared/puzzles.ts) and its
 * component to the client map (src/app/puzzles/index.ts).
 */
export interface PuzzleTypeDefinition {
  /**
   * The client-safe view of `puzzle`. Must never include accepted answers (or hints, explanation,
   * sources); build it from `basePublicView(puzzle)` plus public type-specific display data.
   */
  toPublicView(puzzle: Puzzle): PuzzleView;
  /**
   * Whether `answer` (straight from the `puzzle_answer` frame, unvalidated) solves `puzzle`.
   * Throws `AppError(400, "bad_request")` when `answer` has the wrong shape for this type.
   */
  check(puzzle: Puzzle, answer: unknown): boolean;
  /**
   * Optional: checks the type-specific data the admin screen saves and approves, so a malformed
   * puzzle is refused there instead of failing silently in the game. `content` is already a JSON
   * object. Throws `AppError(400, "invalid_puzzle_content")` or `AppError(400, "invalid_accepted_answers")`.
   * Without it, the admin module only checks that `acceptedAnswers` is present (modules/admin/validate.ts).
   */
  validate?(data: { content: Record<string, unknown>; acceptedAnswers: unknown }): void;
}

/** Implemented types. An approved puzzle of a type missing here does not load. */
const registry: Partial<Record<PuzzleType, PuzzleTypeDefinition>> = {
  text: textPuzzle,
  interactive: interactivePuzzle,
  image_click: imageClickPuzzle,
  choice: choicePuzzle,
  order: orderPuzzle,
};

/** The types the server can show and check right now. */
export const implementedTypes = Object.keys(registry) as PuzzleType[];

export function puzzleType(type: PuzzleType): PuzzleTypeDefinition {
  const definition = registry[type];
  if (!definition) throw new Error(`Puzzle type "${type}" is not implemented`);
  return definition;
}
