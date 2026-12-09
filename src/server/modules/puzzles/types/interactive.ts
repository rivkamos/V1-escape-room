import type { PuzzleTypeDefinition } from ".";
import { MAX_CODE_LENGTH } from "../../../../shared/puzzles";
import { AppError } from "../../../errors";
import { basePublicView, type Puzzle } from "../puzzle";

const DIGITS = /^[0-9]+$/;
const DEFAULT_CODE_LENGTH = 4;

/**
 * A safe (07e): the player enters a code of digits on a keypad (or the keyboard), and the server checks it.
 * - `content`: unused.
 * - `accepted_answers`: an array of codes, each a string of 1-MAX_CODE_LENGTH digits (e.g. `["0512"]`;
 *   strings keep leading zeros; whole numbers like `512` are read as `"512"`). Exact comparison.
 *   The first code sets the safe's length, which is public (the safe shows that many places);
 *   every code must have that length, since only codes of that length can be entered.
 * - answer: a string of exactly that many ASCII digits.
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
  validate({ acceptedAnswers }) {
    // Admin screen: codes as strings (a number would lose leading zeros), all of the same length.
    const valid =
      Array.isArray(acceptedAnswers) &&
      acceptedAnswers.length > 0 &&
      acceptedAnswers.every(
        (a) =>
          typeof a === "string" &&
          DIGITS.test(a) &&
          a.length <= MAX_CODE_LENGTH &&
          a.length === (acceptedAnswers[0] as string).length,
      );
    if (!valid) throw new AppError(400, "invalid_accepted_answers");
  },
};

function acceptedCodes(puzzle: Puzzle): string[] {
  if (!Array.isArray(puzzle.acceptedAnswers)) return [];
  return puzzle.acceptedAnswers
    .map((a) => (typeof a === "number" && Number.isSafeInteger(a) && a >= 0 ? String(a) : a))
    .filter((a): a is string => typeof a === "string" && DIGITS.test(a) && a.length <= MAX_CODE_LENGTH);
}

function codeLength(puzzle: Puzzle): number {
  return acceptedCodes(puzzle)[0]?.length ?? DEFAULT_CODE_LENGTH;
}
