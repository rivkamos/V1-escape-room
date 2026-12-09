"use client";

/**
 * The player's "sounds off" choice, saved in localStorage and shared by every tab of the site.
 * `src/client/sound.ts` reads it; `MuteToggle` (src/app/mute-toggle.tsx) changes it.
 */

const MUTE_KEY = "escape-room:muted";

const listeners = new Set<() => void>();
let mutedCache: boolean | undefined;

/** True when the player turned sounds off. Defaults to false (sounds on). */
export function isMuted(): boolean {
  if (mutedCache === undefined) mutedCache = readStoredMute();
  return mutedCache;
}

/** Turns sounds off/on and saves the choice. */
export function setMuted(muted: boolean): void {
  mutedCache = muted;
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Storage may be blocked (private mode); the choice still holds for this page.
  }
  listeners.forEach((listener) => listener());
}

export function toggleMuted(): void {
  setMuted(!isMuted());
}

/** Calls `listener` whenever the mute state changes (here or in another tab). Returns an unsubscribe. */
export function subscribeMuted(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function onStorage(event: StorageEvent): void {
  if (event.key !== MUTE_KEY) return;
  mutedCache = readStoredMute();
  listeners.forEach((listener) => listener());
}

function readStoredMute(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}
