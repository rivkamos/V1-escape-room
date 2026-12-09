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

function createRoom(body: unknown) {
  return server.request("/api/rooms", { method: "POST", body });
}

describe("POST /api/rooms", () => {
  it("opens a room with a 4-5 letter code and the creator as its only player", async () => {
    const res = await createRoom({ nickname: "שרה", browserId: "browser-sarah-1" });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.room.code).toMatch(/^[A-Z]{4,5}$/);
    expect(body.room.status).toBe("open");
    expect(body.player).toEqual({ id: expect.any(String), nickname: "שרה", online: false });
    expect(body.room.players).toEqual([{ id: body.player.id, nickname: "שרה", online: false }]);
  });

  it("gives every active room a different code", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const res = await createRoom({ nickname: "שרה", browserId: `browser-${i}` });
      expect(res.status).toBe(201);
      codes.add((await res.json()).room.code);
    }
    expect(codes.size).toBe(60);
  });

  it("never hands out a code held by an active room, even when almost every 4-letter code is taken", async () => {
    // Every 4-letter code except ABCD and WXYZ belongs to an open room.
    await server.db.query(
      `INSERT INTO rooms (code, status, created_at, last_activity_at)
       SELECT a || b || c || d, 'open', '2026-03-01T09:00:00Z', '2026-03-01T09:00:00Z'
       FROM unnest(string_to_array('ABCDEFGHJKLMNPQRSTUVWXYZ', NULL)) a,
            unnest(string_to_array('ABCDEFGHJKLMNPQRSTUVWXYZ', NULL)) b,
            unnest(string_to_array('ABCDEFGHJKLMNPQRSTUVWXYZ', NULL)) c,
            unnest(string_to_array('ABCDEFGHJKLMNPQRSTUVWXYZ', NULL)) d
       WHERE a || b || c || d NOT IN ('ABCD', 'WXYZ')`,
    );

    const codes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await createRoom({ nickname: "שרה", browserId: `browser-${i}` });
      expect(res.status).toBe(201);
      codes.push((await res.json()).room.code);
    }
    expect(new Set(codes).size).toBe(5);
    for (const code of codes) expect(code).toMatch(/^(ABCD|WXYZ|[A-Z]{5})$/);
  });
});
