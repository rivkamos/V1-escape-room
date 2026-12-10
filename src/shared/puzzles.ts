/**
 * Wire types of puzzles, shared by server and browser. Keep this file free of Node/browser-only imports.
 *
 * Correct answers, hint text, explanations and sources are server-only and never appear here.
 */

/**
 * Interaction types a puzzle may have (`puzzles.interaction_type`). Each one has a server
 * definition (src/server/modules/puzzles/types/) and a client component (src/app/puzzles/).
 * - `text`: free typing of a Hebrew answer
 * - `interactive`: a safe, a code of digits entered on a keypad
 * - `choice`: pick one option from a list
 * - `order`: put items in the right order (drag, or select and move)
 * - `image_click`: find objects by clicking them in a picture
 */
export const PUZZLE_TYPES = ["text", "choice", "order", "image_click", "interactive"] as const;
export type PuzzleType = (typeof PUZZLE_TYPES)[number];

/** Longest answer a player may submit, in characters. */
export const MAX_ANSWER_LENGTH = 200;

/** What every puzzle type shows: where it sits in the game, and its question. */
export interface PuzzleViewBase {
  id: string;
  /** 1-5 (see ZONE_IDS). */
  zone: number;
  /** Position within its zone. */
  order: number;
  title: string;
  prompt: string;
  /**
   * Present (true) only on the exit puzzle (issue #13, S08): the route's last puzzle, whose solve
   * closes the game. Absent on every other puzzle.
   */
  exit?: true;
}

/** A free-typing puzzle: the question is all the player sees. */
export interface TextPuzzleView extends PuzzleViewBase {
  type: "text";
}

/**
 * A safe (`interactive`): a code of `codeLength` digits, entered on a keypad. The answer is a string
 * of exactly that many ASCII digits (e.g. "0512"). The code itself is server-only.
 */
export interface InteractivePuzzleView extends PuzzleViewBase {
  type: "interactive";
  codeLength: number;
}

/** Most digits a safe code may have. */
export const MAX_CODE_LENGTH = 12;

/**
 * A choice puzzle: pick one option. `options` are in the author's order and nothing marks the
 * correct one. The answer is the chosen option's text, exactly as given here.
 */
export interface ChoicePuzzleView extends PuzzleViewBase {
  type: "choice";
  options: string[];
}

/**
 * An ordering puzzle (chronology or matching): put every item in the right order. `items` come in a
 * fixed shuffled order (the same in every room) that is never the correct one. The answer is every
 * one of `items`, each once, in the player's order.
 */
export interface OrderPuzzleView extends PuzzleViewBase {
  type: "order";
  items: string[];
}

/** The client-safe view of a puzzle. Later puzzle types add a member to this union. */
export type PuzzleView =
  | TextPuzzleView
  | InteractivePuzzleView
  | ImageClickPuzzleView
  | ChoicePuzzleView
  | OrderPuzzleView;

/**
 * WebSocket `puzzle_current` (server → connection or whole room): the room's current puzzle,
 * or `null` when no approved puzzle is loaded at the room's position. Sent on every join and rejoin.
 */
export type PuzzleCurrentFrame = { type: "puzzle_current"; puzzle: PuzzleView | null };

/**
 * WebSocket `puzzle_answer` (client → server): a player's answer to the puzzle `puzzleId`.
 * `answer`'s shape depends on the puzzle type (`text`: a string; `choice`: the chosen option's
 * text; `order`: every item's text, in the player's order).
 */
export type PuzzleAnswerFrame = { type: "puzzle_answer"; puzzleId: string; answer: unknown };

/** WebSocket `puzzle_answer_result` (server → the answering player's tabs only): right or wrong. */
export type PuzzleAnswerResultFrame = { type: "puzzle_answer_result"; puzzleId: string; correct: boolean };

/**
 * One clickable object in an `image_click` picture. Position and size are percentages (0-100) of
 * the picture's width and height, from its top-left corner (the picture is shown at 16:9).
 */
export interface ImageClickRegion {
  /** Stable id, sent back in the answer. */
  id: string;
  /** Name of the object, for the accessible list and the tooltip (e.g. "מנורת שמן"). */
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** What the player discovers on picking the object (optional, public: never the answer itself). */
  reveal?: string;
}

/**
 * Clicking objects in a picture: the player picks `select` of the `regions` and sends their ids
 * (`answer`: an array of region ids, in any order). Every region is listed the same way; which
 * ones are correct is known only to the server.
 */
export interface ImageClickPuzzleView extends PuzzleViewBase {
  type: "image_click";
  /** Same-origin URL of the picture (16:9, e.g. a zone background). */
  image: string;
  /** Text alternative of the picture; "" when the puzzle gives none. */
  imageAlt: string;
  regions: ImageClickRegion[];
  /** How many objects to pick. */
  select: number;
}

// ---- Shared progression (issue #5) ----

/**
 * A puzzle the room has solved: who solved it, when, and what it teaches. The explanation and
 * sources of a puzzle reach clients only here, after the room solved it.
 */
export interface SolveView {
  puzzleId: string;
  zone: number;
  order: number;
  title: string;
  /** The one player credited with the solve (the server decides when answers race). */
  solvedBy: { id: string; nickname: string };
  /** ISO time of the correct answer, by the server clock. */
  solvedAt: string;
  /** A short note on the historical or geographical concept (S06 knowledge card). May be empty. */
  explanation: string;
  sources: string;
}

/** Where the room is in the game. Sent in full on every join and after every solve. */
export interface ProgressView {
  /** Solved puzzles, in the order the room solved them. The current puzzle's number is `solved.length + 1`. */
  solved: SolveView[];
  /**
   * Puzzles in the game: approved puzzles, plus any the room solved that were unapproved since. As of
   * the last join or solve: approving puzzles mid-game shows in the count at the next solve.
   */
  total: number;
  /** The room has solved every puzzle (the room's status is then `finished`). */
  finished: boolean;
}

/** WebSocket `puzzle_progress` (server → connection on every join, whole room after every solve). */
export type PuzzleProgressFrame = { type: "puzzle_progress"; progress: ProgressView };

/**
 * WebSocket `puzzle_solved` (server → whole room): someone just solved the current puzzle. Followed
 * by `puzzle_progress` and `puzzle_current` (the next puzzle, or null when the room has finished).
 */
export type PuzzleSolvedFrame = { type: "puzzle_solved"; solve: SolveView };

/**
 * WebSocket `puzzle_already_solved` (server → the answering connection): the answer was for a puzzle
 * the room had already solved (another player was first, or the tab was behind). Not a wrong answer:
 * "moving on together". A fresh `puzzle_current` follows.
 */
export type PuzzleAlreadySolvedFrame = { type: "puzzle_already_solved"; puzzleId: string };
