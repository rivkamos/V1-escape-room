import { expect } from "vitest";
import type { TestServer, TestSocket } from "./test-server";

/**
 * Room helpers for tests of any module that works inside a room:
 *
 *   const { code } = await openRoom(server, "שרה", "browser-sarah");
 *   const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
 */

/** Opens a room over HTTP; returns its code and the creator's player id. */
export async function openRoom(server: TestServer, nickname: string, browserId: string): Promise<{ code: string; playerId: string }> {
  const res = await server.request("/api/rooms", { method: "POST", body: { nickname, browserId } });
  expect(res.status).toBe(201);
  const body = await res.json();
  return { code: body.room.code, playerId: body.player.id };
}

/** Joins a room over HTTP; returns the player id. */
export async function joinOverHttp(server: TestServer, code: string, nickname: string, browserId: string): Promise<string> {
  const res = await server.request(`/api/rooms/${code}/join`, { method: "POST", body: { nickname, browserId } });
  expect(res.status).toBe(200);
  return (await res.json()).player.id;
}

/** Opens a socket and sends `room_join`; returns the socket and the `room_state` it received. */
export async function enterRoom(
  server: TestServer,
  code: string,
  browserId: string,
): Promise<{ ws: TestSocket; state: Record<string, unknown> }> {
  const ws = await server.connectWs();
  ws.send({ type: "room_join", code, browserId });
  return { ws, state: await ws.next("room_state") };
}

/**
 * Reads and drops every frame already sent to `ws` (e.g. the join frames each module sends after
 * `room_state`: `puzzle_current`, `chat_history`, ...), so the test's next `ws.next()` is whatever it
 * causes. The server handles a connection's frames in order, so everything sent before the answer to
 * this probe has arrived by then.
 */
export async function settle(ws: TestSocket): Promise<void> {
  ws.send({ type: "settle_probe" });
  for (;;) {
    const frame = await ws.next();
    if (frame.type === "error" && frame.requestType === "settle_probe") return;
  }
}
