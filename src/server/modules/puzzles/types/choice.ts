import type { PuzzleTypeDefinition } from ".";
import { AppError } from "../../../errors";
import { basePublicView, type Puzzle } from "../puzzle";
import { strings } from "./strings";

/**
 * Choice from a list: the player picks one option.
 * - `content`: `{ options: string[] }`, shown in this order. Nothing in it marks the correct option.
 * - `accepted_answers`: the text of every correct option (usually one), as in `options` (spaces at
 *   either end do not count).
 * - answer: the chosen option's text, which must be one of `options` (else `bad_request`).
 */
export const choicePuzzle: PuzzleTypeDefinition = {
  toPublicView(puzzle) {
    return { ...basePublicView(puzzle), type: "choice", options: options(puzzle) };
  },
  check(puzzle, answer) {
    if (typeof answer !== "string" || !options(puzzle).includes(answer)) throw new AppError(400, "bad_request");
    return strings(puzzle.acceptedAnswers).some((accepted) => accepted.trim() === answer.trim());
  },
};

function options(puzzle: Puzzle): string[] {
  const content = puzzle.content as { options?: unknown } | null;
  return strings(content?.options);
}

