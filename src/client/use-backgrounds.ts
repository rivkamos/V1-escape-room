"use client";

import { useCallback, useEffect, useState } from "react";
import type { BackgroundsStateFrame, GameBackgrounds } from "../shared/backgrounds";
import type { WsMessage } from "./socket";

/** Same-origin paths only (built-in illustrations and uploads): safe inside CSS `url("...")`. */
const SAFE_URL = /^\/[A-Za-z0-9_./-]+$/;

/**
 * The room backgrounds the admin chose, from `backgrounds_state` frames (sent on every join and
 * pushed on each change). Pass `handleMessage` on to `useRoom`'s `onMessage`.
 */
export function useBackgrounds() {
  const [backgrounds, setBackgrounds] = useState<GameBackgrounds | null>(null);
  const handleMessage = useCallback((message: WsMessage) => {
    if (message.type === "backgrounds_state") setBackgrounds((message as BackgroundsStateFrame).backgrounds);
  }, []);
  return { backgrounds, handleMessage };
}

/**
 * The background a puzzle shows: its own, else its zone's (1-5). Without a puzzle, or before the
 * first frame, null (the cave entrance of globals.css).
 */
export function backgroundFor(
  backgrounds: GameBackgrounds | null,
  puzzle: { id: string; zone: number } | null | undefined,
): string | null {
  if (!backgrounds || !puzzle) return null;
  return backgrounds.puzzles[puzzle.id] ?? backgrounds.zones[puzzle.zone - 1]?.url ?? null;
}

/** Shows `url` as the page's scene illustration (body `--scene-image`) while mounted; null keeps the default. */
export function useSceneBackground(url: string | null): void {
  useEffect(() => {
    if (url === null || !SAFE_URL.test(url)) return;
    const style = document.body.style;
    style.setProperty("--scene-image", `url("${url}")`);
    return () => {
      style.removeProperty("--scene-image");
    };
  }, [url]);
}
