"use client";

import { useCallback, useState } from "react";
import type { PuzzleAnswerResultFrame, PuzzleCurrentFrame, PuzzleView } from "../shared/puzzles";
import type { WsMessage } from "./socket";
import { play } from "./sound";

/** The last answer's verdict for the puzzle on screen, or null before any answer. */
export type AnswerFeedback = "correct" | "wrong" | null;

export type PuzzleState =
  /** Before the server has said which puzzle the room is on. */
  | { kind: "loading" }
  /** `puzzle` is null when no approved puzzle is loaded at the room's position. */
  | { kind: "ready"; puzzle: PuzzleView | null; feedback: AnswerFeedback; error: string | null };

/**
 * The room's current puzzle and this player's last verdict, from WebSocket frames. Pass
 * `handleMessage` to `useRoom(code, handleMessage)`. Plays the correct/wrong sound on each verdict.
 */
export function usePuzzle() {
  const [state, setState] = useState<PuzzleState>({ kind: "loading" });

  const handleMessage = useCallback((message: WsMessage) => {
    if (message.type === "puzzle_current") {
      const { puzzle } = message as PuzzleCurrentFrame;
      setState((s) =>
        // A rejoin re-sends the same puzzle: keep its feedback. A new puzzle starts clean.
        s.kind === "ready" && s.puzzle?.id === puzzle?.id ? { ...s, puzzle } : { kind: "ready", puzzle, feedback: null, error: null },
      );
    } else if (message.type === "puzzle_answer_result") {
      const { puzzleId, correct } = message as PuzzleAnswerResultFrame;
      play(correct ? "correct" : "wrong");
      setState((s) =>
        s.kind === "ready" && s.puzzle?.id === puzzleId ? { ...s, feedback: correct ? "correct" : "wrong", error: null } : s,
      );
    } else if (message.type === "error" && message.requestType === "puzzle_answer") {
      const code = String(message.code);
      setState((s) => (s.kind === "ready" ? { ...s, feedback: null, error: code } : s));
    }
  }, []);

  return { state, handleMessage };
}
