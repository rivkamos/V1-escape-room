import type { AnswerFeedback } from "../../client/use-puzzle";
import type { PuzzleView } from "../../shared/puzzles";

/** What every puzzle-type component receives. */
export interface PuzzleProps<V extends PuzzleView = PuzzleView> {
  puzzle: V;
  /** Sends an answer to the server; its shape is the type's (`text`: a string). */
  submit(answer: unknown): void;
  /** The last verdict on this puzzle, e.g. to clear or shake the field. */
  feedback: AnswerFeedback;
}
