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
