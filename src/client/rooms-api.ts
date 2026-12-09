"use client";

import type { PlayerInput, RoomEntry } from "../shared/rooms";

export type RoomResult = { ok: true; entry: RoomEntry } | { ok: false; code: string };

/** Opens a new room; the caller becomes its first player. */
export function createRoom(input: PlayerInput): Promise<RoomResult> {
  return post("/api/rooms", input);
}

/** Joins the room with `code`. Calling it again from the same browser returns the same player. */
export function joinRoom(code: string, input: PlayerInput): Promise<RoomResult> {
  return post(`/api/rooms/${encodeURIComponent(code.trim())}/join`, input);
}

async function post(path: string, body: PlayerInput): Promise<RoomResult> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data: unknown = await res.json();
    if (res.ok) return { ok: true, entry: data as RoomEntry };
    const code = (data as { error?: { code?: unknown } }).error?.code;
    return { ok: false, code: typeof code === "string" ? code : "internal_error" };
  } catch {
    return { ok: false, code: "internal_error" };
  }
}
