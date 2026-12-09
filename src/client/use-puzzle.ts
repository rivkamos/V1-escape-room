"use client";

import { useCallback, useState } from "react";
import type { PuzzleAnswerResultFrame, PuzzleCurrentFrame, PuzzleView } from "../shared/puzzles";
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
 * The room's current puzzle and this player's last verdict, from WebSocket frames. Pass
 * `handleMessage` to `useRoom(code, handleMessage)`, and call `answerSent()` when sending a
 * `puzzle_answer`. Plays the correct/wrong sound on each verdict.
 */
export function usePuzzle() {
  const [state, setState] = useState<PuzzleState>({ kind: "loading" });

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
      play(feedback);
      setState((s) =>
        s.kind === "ready" && s.puzzle?.id === puzzleId ? { ...s, feedback, error: null, checking: false } : s,
      );
    } else if (message.type === "error" && message.requestType === "puzzle_answer") {
      const code = String(message.code);
      setState((s) => (s.kind === "ready" ? { ...s, feedback: null, error: code, checking: false } : s));
    }
  }, []);

  /** An answer is on its way: clear the last verdict (so a repeated one is announced again) and wait. */
  const answerSent = useCallback(() => {
    setState((s) => (s.kind === "ready" ? { ...s, feedback: null, error: null, checking: true } : s));
  }, []);

  return { state, handleMessage, answerSent };
}
