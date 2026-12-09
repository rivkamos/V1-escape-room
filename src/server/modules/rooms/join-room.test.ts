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

async function openRoom(nickname = "שרה", browserId = "browser-sarah"): Promise<string> {
  const res = await server.request("/api/rooms", { method: "POST", body: { nickname, browserId } });
  expect(res.status).toBe(201);
  return (await res.json()).room.code;
}

function join(code: string, body: unknown) {
  return server.request(`/api/rooms/${code}/join`, { method: "POST", body });
}

describe("POST /api/rooms/:code/join", () => {
  it("adds the player to the room with that code", async () => {
    const code = await openRoom("שרה", "browser-sarah");

    const res = await join(code, { nickname: "רבקה", browserId: "browser-rivka" });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.player).toEqual({ id: expect.any(String), nickname: "רבקה", online: false });
    expect(body.room).toEqual({
      code,
      status: "open",
      players: [
        { id: expect.any(String), nickname: "שרה", online: false },
        { id: body.player.id, nickname: "רבקה", online: false },
      ],
      clock: {
        durationMs: 2_700_000,
        startedAt: null,
        finishedAt: null,
        serverNow: "2026-03-01T10:00:00.000Z",
        elapsedMs: null,
        late: false,
      },
    });
  });

  it("never sends any player's browser id", async () => {
    const code = await openRoom("שרה", "browser-sarah");

    const res = await join(code, { nickname: "רבקה", browserId: "browser-rivka" });

    const text = await res.text();
    expect(text).not.toContain("browser-sarah");
    expect(text).not.toContain("browser-rivka");
  });

  it("accepts the code in lower case", async () => {
    const code = await openRoom();

    const res = await join(code.toLowerCase(), { nickname: "רבקה", browserId: "browser-rivka" });

    expect(res.status).toBe(200);
    expect((await res.json()).room.code).toBe(code);
  });

  it("rejects a code no room has with room_not_found", async () => {
    await openRoom();

    const res = await join("QQQQQ", { nickname: "רבקה", browserId: "browser-rivka" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "room_not_found" } });
  });

  it("rejects the code of a closed room with room_closed", async () => {
    const code = await openRoom();
    await server.db.query("UPDATE rooms SET status = 'closed' WHERE code = $1", [code]);

    const res = await join(code, { nickname: "רבקה", browserId: "browser-rivka" });

    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: { code: "room_closed" } });
  });

  it("lets up to 8 players in and turns the 9th away with room_full", async () => {
    const code = await openRoom("שחקן 1", "browser-1");
    for (let i = 2; i <= 8; i++) {
      const res = await join(code, { nickname: `שחקן ${i}`, browserId: `browser-${i}` });
      expect(res.status).toBe(200);
    }

    const res = await join(code, { nickname: "שחקן 9", browserId: "browser-9" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: "room_full" } });
  });

  it("keeps the cap at 8 when many players join at the same moment", async () => {
    const code = await openRoom("שחקן 0", "browser-0");

    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => join(code, { nickname: `שחקן ${i + 1}`, browserId: `browser-${i + 1}` })),
    );

    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 200, 409, 409, 409, 409, 409]);
  });

  it("rejects a nickname already used in the room with nickname_taken", async () => {
    const code = await openRoom("שרה", "browser-sarah");

    const res = await join(code, { nickname: "שרה", browserId: "browser-other" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: "nickname_taken" } });
  });

  it("treats nicknames that differ only in surrounding spaces or letter case as the same", async () => {
    const code = await openRoom("Sarah", "browser-sarah");

    const spaced = await join(code, { nickname: "  Sarah ", browserId: "browser-2" });
    const cased = await join(code, { nickname: "sarah", browserId: "browser-3" });

    expect(await spaced.json()).toEqual({ error: { code: "nickname_taken" } });
    expect(await cased.json()).toEqual({ error: { code: "nickname_taken" } });
  });

  it("returns the same player when a browser already in the room joins again, even when the room is full", async () => {
    const code = await openRoom("שחקן 1", "browser-1");
    const first = await (await join(code, { nickname: "רבקה", browserId: "browser-rivka" })).json();
    for (let i = 3; i <= 8; i++) await join(code, { nickname: `שחקן ${i}`, browserId: `browser-${i}` });

    const res = await join(code, { nickname: "רבקה", browserId: "browser-rivka" });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.player).toEqual({ id: first.player.id, nickname: "רבקה", online: false });
    expect(body.room.players).toHaveLength(8);
  });

  it("keeps the original nickname when a returning browser sends a different one", async () => {
    const code = await openRoom("שרה", "browser-sarah");
    const first = await (await join(code, { nickname: "רבקה", browserId: "browser-rivka" })).json();

    const res = await join(code, { nickname: "רבקי", browserId: "browser-rivka" });

    expect(res.status).toBe(200);
    expect((await res.json()).player).toEqual({ id: first.player.id, nickname: "רבקה", online: false });
  });

  it("lets a solo player play alone and a friend join with the code later", async () => {
    const code = await openRoom("שרה", "browser-sarah");
    await server.clock.advance(20 * 60_000);

    const res = await join(code, { nickname: "רבקה", browserId: "browser-rivka" });

    expect(res.status).toBe(200);
    expect((await res.json()).room.players.map((p: { nickname: string }) => p.nickname)).toEqual(["שרה", "רבקה"]);
  });

  it("allows the same nickname in a different room", async () => {
    await openRoom("שרה", "browser-sarah");
    const otherCode = await openRoom("רבקה", "browser-rivka");

    const res = await join(otherCode, { nickname: "שרה", browserId: "browser-sarah-2" });

    expect(res.status).toBe(200);
  });
});
