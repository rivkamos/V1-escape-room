"use client";

import { useCallback, useRef, useState } from "react";
import type { HintLevel, HintListFrame, HintOpenedFrame, OpenedHint } from "../shared/hints";
import type { PuzzleCurrentFrame } from "../shared/puzzles";
import type { WsMessage } from "./socket";

export interface HintsState {
  /** Opened hints the server sent (only ever opened ones: the text of a closed hint never arrives). */
  hints: OpenedHint[];
  /** The level this browser asked for and is waiting on, or null. */
  pending: HintLevel | null;
  /** Error code of the last refused `hint_request`, until the next request or puzzle. */
  error: string | null;
  /** The hint opened last while this page watched (for the screen-reader announcement), or null. */
  latest: OpenedHint | null;
  /** Call right after sending a `hint_request` for `level` of `puzzleId`. */
  requested(level: HintLevel, puzzleId: string): void;
  /** Pass to `useRoom(code, onMessage)`: handles the hint frames, ignores the rest. */
  onMessage(message: WsMessage): void;
}

/**
 * The room's opened hints, kept from the WebSocket: `hint_list` (on every join and rejoin, and in
 * answer to a request for a hint already open) replaces them, `hint_opened` adds one. A new current
 * puzzle starts with no hints.
 */
export function useHints(): HintsState {
  const [hints, setHints] = useState<OpenedHint[]>([]);
  const [pending, setPending] = useState<HintLevel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latest, setLatest] = useState<OpenedHint | null>(null);
  /** The room's current puzzle, to start a new puzzle clean. */
  const puzzleId = useRef<string | null>(null);
  /** The puzzle of the last request, so a late refusal for a puzzle the room left is dropped. */
  const requestedFor = useRef<string | null>(null);

  const onMessage = useCallback((message: WsMessage) => {
    if (message.type === "hint_list") {
      setHints((message as HintListFrame).hints);
      setPending(null);
    } else if (message.type === "hint_opened") {
      const { hint } = message as HintOpenedFrame;
      setHints((list) =>
        list.some((h) => h.puzzleId === hint.puzzleId && h.level === hint.level) ? list : [...list, hint],
      );
      setLatest(hint);
      setPending((level) => (level === hint.level ? null : level));
    } else if (message.type === "error" && message.requestType === "hint_request") {
      setPending(null);
      if (requestedFor.current !== puzzleId.current) return;
      setError(String(message.code));
    } else if (message.type === "puzzle_current") {
      const id = (message as PuzzleCurrentFrame).puzzle?.id ?? null;
      if (puzzleId.current === id) return;
      puzzleId.current = id;
      setError(null);
      setPending(null);
      setHints((list) => list.filter((h) => h.puzzleId === id));
    }
  }, []);

  const requested = useCallback((level: HintLevel, forPuzzle: string) => {
    requestedFor.current = forPuzzle;
    setError(null);
    setPending(level);
  }, []);

  return { hints, pending, error, latest, requested, onMessage };
}
