"use client";

/**
 * What the browser remembers about the player: a random browser id (how the server recognises a
 * returning player) and the last nickname used. Nothing else is stored.
 */
const BROWSER_ID_KEY = "escape-room:browserId";
const NICKNAME_KEY = "escape-room:nickname";

/** The browser's id, created on first use and kept in localStorage. */
export function getBrowserId(): string {
  let id = localStorage.getItem(BROWSER_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(BROWSER_ID_KEY, id);
  }
  return id;
}

/** The nickname used last time, or "" if there is none. */
export function getSavedNickname(): string {
  return localStorage.getItem(NICKNAME_KEY) ?? "";
}

export function saveNickname(nickname: string): void {
  localStorage.setItem(NICKNAME_KEY, nickname);
}
