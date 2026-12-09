import type { AnswerFeedback } from "../../client/use-puzzle";
import type { PuzzleView } from "../../shared/puzzles";

/** What every puzzle-type component receives. */
export interface PuzzleProps<V extends PuzzleView = PuzzleView> {
  puzzle: V;
  /** Sends an answer to the server; its shape is the type's (`text`: a string). */
  submit(answer: unknown): void;
  /** The last verdict on this puzzle, e.g. to clear or lock the field. */
  feedback: AnswerFeedback;
  /** An answer is waiting for the server's verdict: show loading, do not send another. */
  checking: boolean;
  /** False while the connection is down: answers would be lost, so do not send. */
  connected: boolean;
  /** Id of the panel's feedback line, for `aria-describedby` on the answer control. */
  feedbackId: string;
}
