"use client";

import { useCallback, useState } from "react";
import type {
  ProgressView,
  PuzzleAlreadySolvedFrame,
  PuzzleAnswerResultFrame,
  PuzzleCurrentFrame,
  PuzzleProgressFrame,
  PuzzleSolvedFrame,
  PuzzleView,
  SolveView,
} from "../shared/puzzles";
import type { WsMessage } from "./socket";
import { play } from "./sound";

/** This player's last verdict on the current puzzle: `null` before any answer (or while checking one). */
export type AnswerFeedback = "correct" | "wrong" | null;

export type PuzzleState =
  /** Before the server has said which puzzle the room is on. */
  | { kind: "loading" }
  /**
   * `puzzle` is null when no approved puzzle is loaded at the room's position. `checking` is true
   * from sending an answer until the server's verdict (or error) arrives.
   */
  | {
      kind: "ready";
      puzzle: PuzzleView | null;
      feedback: AnswerFeedback;
      error: string | null;
      checking: boolean;
    };

/**
 * The room's shared progress (issue #5), apart from the current puzzle.
 * - `progress`: what the room solved, by whom (null until the first join snapshot).
 * - `card`: the knowledge card of the latest solve (S06). `live` when the solve happened while this
 *   page watched (play the unlock animation, announce the solver); a snapshot on (re)join shows it still.
 *   Null when there is none or the player closed it. It stays on through the next puzzle (non-blocking).
 * - `alreadySolved`: this player's last answer was to a puzzle the room had already solved ("moving on
 *   together"), until they answer again.
 */
export interface Progression {
  progress: ProgressView | null;
  card: { solve: SolveView; live: boolean } | null;
  alreadySolved: boolean;
  /** Closes the knowledge card. */
  closeCard(): void;
}

/**
 * The room's current puzzle and this player's last verdict, from WebSocket frames. Pass
 * `handleMessage` to `useRoom(code, handleMessage)`, and call `answerSent()` when sending a
 * `puzzle_answer`. `progression` is the room's shared progress. Plays the wrong sound on this player's
 * wrong answer, and the correct sound for everyone when the room solves a puzzle.
 */
export function usePuzzle() {
  const [state, setState] = useState<PuzzleState>({ kind: "loading" });
  const [progress, setProgress] = useState<ProgressView | null>(null);
  const [card, setCard] = useState<Progression["card"]>(null);
  /** The last card the player closed, so a rejoin snapshot does not bring it back. */
  const [closedId, setClosedId] = useState<string | null>(null);
  const [alreadySolved, setAlreadySolved] = useState(false);

  const handleMessage = useCallback((message: WsMessage) => {
    if (message.type === "puzzle_current") {
      const { puzzle } = message as PuzzleCurrentFrame;
      setState((s) =>
        // A rejoin re-sends the same puzzle: keep its feedback (an answer sent while the connection
        // was down is lost, so stop waiting for it). A new puzzle starts clean.
        s.kind === "ready" && s.puzzle?.id === puzzle?.id
          ? { ...s, puzzle, checking: false }
          : {
              kind: "ready",
              puzzle,
              feedback: null,
              error: null,
              checking: false,
            },
      );
    } else if (message.type === "puzzle_answer_result") {
      const { puzzleId, correct } = message as PuzzleAnswerResultFrame;
      const feedback = correct ? "correct" : "wrong";
      // A right answer sounds with `puzzle_solved`, which the whole room gets.
      if (!correct) play(feedback);
      setState((s) =>
        s.kind === "ready" && s.puzzle?.id === puzzleId ? { ...s, feedback, error: null, checking: false } : s,
      );
    } else if (message.type === "puzzle_solved") {
      const { solve } = message as PuzzleSolvedFrame;
      play("correct");
      setCard({ solve, live: true });
      setAlreadySolved(false);
    } else if (message.type === "puzzle_progress") {
      const { progress } = message as PuzzleProgressFrame;
      setProgress(progress);
      const latest = progress.solved.at(-1);
      // A snapshot (join, rejoin) shows the latest solve's card without the animation, unless it is
      // already showing or the player closed it.
      setCard((c) => (!latest || c?.solve.puzzleId === latest.puzzleId ? c : { solve: latest, live: false }));
    } else if (message.type === "puzzle_already_solved") {
      const { puzzleId } = message as PuzzleAlreadySolvedFrame;
      setAlreadySolved(true);
      setState((s) =>
        s.kind === "ready" && s.puzzle?.id === puzzleId ? { ...s, feedback: null, error: null, checking: false } : s,
      );
    } else if (message.type === "error" && message.requestType === "puzzle_answer") {
      const code = String(message.code);
      setState((s) => (s.kind === "ready" ? { ...s, feedback: null, error: code, checking: false } : s));
    }
  }, []);

  /** An answer is on its way: clear the last verdict (so a repeated one is announced again) and wait. */
  const answerSent = useCallback(() => {
    setAlreadySolved(false);
    setState((s) => (s.kind === "ready" ? { ...s, feedback: null, error: null, checking: true } : s));
  }, []);

  const cardId = card?.solve.puzzleId ?? null;
  const closeCard = useCallback(() => setClosedId(cardId), [cardId]);

  const shownCard = card && card.solve.puzzleId !== closedId ? card : null;
  const progression: Progression = { progress, card: shownCard, alreadySolved, closeCard };
  return { state, handleMessage, answerSent, progression };
}
