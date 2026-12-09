import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

async function openRoom(nickname: string, browserId: string): Promise<{ code: string; playerId: string }> {
  const res = await server.request("/api/rooms", { method: "POST", body: { nickname, browserId } });
  const body = await res.json();
  return { code: body.room.code, playerId: body.player.id };
}

describe("GET /api/rooms/:code", () => {
  it("returns the room and the caller's player to a browser that is in the room", async () => {
    const { code, playerId } = await openRoom("שרה", "browser-sarah");
    await server.request(`/api/rooms/${code}/join`, { method: "POST", body: { nickname: "רבקה", browserId: "browser-rivka" } });

    const res = await server.request(`/api/rooms/${code.toLowerCase()}?browserId=browser-sarah`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      room: {
        code,
        status: "open",
        players: [
          { id: playerId, nickname: "שרה", online: false },
          { id: expect.any(String), nickname: "רבקה", online: false },
        ],
        clock: {
          durationMs: 2_700_000,
          startedAt: null,
          finishedAt: null,
          serverNow: "2026-03-01T10:00:00.000Z",
          elapsedMs: null,
          late: false,
        },
      },
      player: { id: playerId, nickname: "שרה", online: false },
    });
  });

  it("does not add a browser that is not in the room, and answers not_in_room", async () => {
    const { code } = await openRoom("שרה", "browser-sarah");

    const res = await server.request(`/api/rooms/${code}?browserId=browser-stranger`);
    const after = await server.request(`/api/rooms/${code}?browserId=browser-sarah`);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: "not_in_room" } });
    expect((await after.json()).room.players).toHaveLength(1);
  });

  it("answers room_not_found and room_closed like join does", async () => {
    const { code } = await openRoom("שרה", "browser-sarah");

    const missing = await server.request("/api/rooms/QQQQQ?browserId=browser-sarah");
    await server.db.query("UPDATE rooms SET status = 'closed' WHERE code = $1", [code]);
    const closed = await server.request(`/api/rooms/${code}?browserId=browser-sarah`);

    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: { code: "room_not_found" } });
    expect(closed.status).toBe(410);
    expect(await closed.json()).toEqual({ error: { code: "room_closed" } });
  });

  it("rejects a missing browser id with invalid_browser_id", async () => {
    const { code } = await openRoom("שרה", "browser-sarah");

    const res = await server.request(`/api/rooms/${code}`);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "invalid_browser_id" } });
  });
});
