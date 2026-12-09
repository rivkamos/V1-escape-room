import type { PuzzleTypeDefinition } from ".";
import { MAX_ANSWER_LENGTH } from "../../../../shared/puzzles";
import { answerMatches } from "../../../answers";
import { AppError } from "../../../errors";
import { basePublicView } from "../puzzle";

/**
 * Free typing of a Hebrew answer.
 * - `content`: unused.
 * - `accepted_answers`: an array of strings, each one accepted way of writing the answer. The
 *   comparison ignores niqqud, final letters, spaces, quotes and ktiv male/haser (src/server/answers).
 * - answer: a non-blank string of at most MAX_ANSWER_LENGTH characters.
 */
export const textPuzzle: PuzzleTypeDefinition = {
  toPublicView(puzzle) {
    return { ...basePublicView(puzzle), type: "text" };
  },
  check(puzzle, answer) {
    if (typeof answer !== "string" || answer.trim() === "" || [...answer].length > MAX_ANSWER_LENGTH) {
      throw new AppError(400, "bad_request");
    }
    const accepted = Array.isArray(puzzle.acceptedAnswers)
      ? puzzle.acceptedAnswers.filter((a): a is string => typeof a === "string")
      : [];
    return answerMatches(answer, accepted);
  },
};
