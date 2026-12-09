"use client";

import { storedFlag } from "./stored-flag";

/**
 * The player's "sounds off" choice, saved in localStorage and shared by every tab of the site.
 * `src/client/sound.ts` reads it; `MuteToggle` (src/app/mute-toggle.tsx) changes it.
 */
const muted = storedFlag("escape-room:muted");

/** True when the player turned sounds off. Defaults to false (sounds on). */
export const isMuted = muted.get;

/** Turns sounds off/on and saves the choice. */
export const setMuted = muted.set;

export const toggleMuted = muted.toggle;

/** Calls `listener` whenever the mute state changes (here or in another tab). Returns an unsubscribe. */
export const subscribeMuted = muted.subscribe;
