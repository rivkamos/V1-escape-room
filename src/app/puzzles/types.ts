import type { PuzzleView } from "../../shared/puzzles";

/** The last answer's verdict for the puzzle on screen, or null before any answer. */
export type AnswerFeedback = "correct" | "wrong" | null;

/** What every puzzle-type component receives. */
export interface PuzzleProps<V extends PuzzleView = PuzzleView> {
  puzzle: V;
  /** Sends an answer to the server; its shape is the type's (`text`: a string). */
  submit(answer: unknown): void;
  feedback: AnswerFeedback;
}
