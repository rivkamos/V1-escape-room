import type { PuzzleTypeDefinition } from ".";
import { MAX_CODE_LENGTH } from "../../../../shared/puzzles";
import { AppError } from "../../../errors";
import { basePublicView, type Puzzle } from "../puzzle";

const DIGITS = /^[0-9]+$/;
const DEFAULT_CODE_LENGTH = 4;

/**
 * A safe (07e): the player enters a code of digits on a keypad (or turns the dial) and the server checks it.
 * - `content`: `{ codeLength?: number }`, the number of digits (1-MAX_CODE_LENGTH). Public: the safe
 *   shows that many places. When missing, the length of the first accepted code.
 * - `accepted_answers`: an array of digit strings (e.g. `["0512"]`; strings, so leading zeros count).
 *   Exact comparison. Server-only, like every answer.
 * - answer: a string of exactly `codeLength` ASCII digits.
 */
export const interactivePuzzle: PuzzleTypeDefinition = {
  toPublicView(puzzle) {
    return { ...basePublicView(puzzle), type: "interactive", codeLength: codeLength(puzzle) };
  },
  check(puzzle, answer) {
    if (typeof answer !== "string" || !DIGITS.test(answer) || answer.length !== codeLength(puzzle)) {
      throw new AppError(400, "bad_request");
    }
    return acceptedCodes(puzzle).includes(answer);
  },
};

function acceptedCodes(puzzle: Puzzle): string[] {
  return Array.isArray(puzzle.acceptedAnswers)
    ? puzzle.acceptedAnswers.filter((a): a is string => typeof a === "string" && DIGITS.test(a))
    : [];
}

function codeLength(puzzle: Puzzle): number {
  const content = puzzle.content as { codeLength?: unknown } | null;
  const fromContent = content?.codeLength;
  if (isValidLength(fromContent)) return fromContent;
  const fromAnswer = acceptedCodes(puzzle)[0]?.length;
  return isValidLength(fromAnswer) ? fromAnswer : DEFAULT_CODE_LENGTH;
}

function isValidLength(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_CODE_LENGTH;
}
