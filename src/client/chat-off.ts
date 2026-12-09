"use client";

import { storedFlag } from "./stored-flag";

/**
 * The player's "chat off" choice, saved in localStorage and shared by every tab of the site.
 * Off only hides the chat in this browser: messages still arrive, so turning it back on shows them all.
 */
export const chatOff = storedFlag("escape-room:chat-off");
