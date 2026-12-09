"use client";

import { useCallback, useRef, useState } from "react";
import type { JourneySummary, JourneySummaryFrame } from "../shared/journey";
import type { PuzzleCurrentFrame, PuzzleView } from "../shared/puzzles";
import { ZONE_IDS } from "../shared/backgrounds";
import type { WsMessage } from "./socket";

/** How many zones the route has (5). */
export const ZONE_COUNT = ZONE_IDS.length;

/**
 * The route zone (1-5) a puzzle stands in: its own zone; the exit puzzle always stands at the end of
 * the route (Jerusalem's gate), since it comes last whatever its zone (issue #13).
 */
export function routeZone(puzzle: Pick<PuzzleView, "zone" | "exit">): number {
  return puzzle.exit ? ZONE_COUNT : Math.min(Math.max(puzzle.zone, 1), ZONE_COUNT);
}

/** A zone transition to play (S07). `key` changes with every transition, to restart its animation. */
export interface ZoneTransition {
  zone: number;
  key: number;
}

/**
 * The journey (issue #13), from WebSocket frames: the end-of-game summary (`journey_summary`) and the
 * zone transition. Pass `handleMessage` on to `useRoom`'s `onMessage`.
 *
 * The transition plays only when the room moves into another zone while this page watches: the first
 * `puzzle_current` after a `room_state` (join, rejoin) is a snapshot, so late joiners and rejoiners land
 * in their zone without replaying it.
 */
export function useJourney() {
  const [summary, setSummary] = useState<JourneySummary | null>(null);
  const [transition, setTransition] = useState<ZoneTransition | null>(null);
  const zone = useRef<number | null>(null);
  const snapshot = useRef(true);
  const counter = useRef(0);

  const handleMessage = useCallback((message: WsMessage) => {
    if (message.type === "room_state") {
      snapshot.current = true;
    } else if (message.type === "puzzle_current") {
      const { puzzle } = message as PuzzleCurrentFrame;
      const next = puzzle ? routeZone(puzzle) : null;
      if (snapshot.current) {
        snapshot.current = false;
        setTransition(null);
      } else if (next !== null && zone.current !== null && next !== zone.current) {
        counter.current += 1;
        setTransition({ zone: next, key: counter.current });
      }
      if (next !== null) zone.current = next;
    } else if (message.type === "journey_summary") {
      setSummary((message as JourneySummaryFrame).summary);
    }
  }, []);

  const endTransition = useCallback(() => setTransition(null), []);

  return { summary, transition, endTransition, handleMessage };
}
