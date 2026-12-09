import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";

const HOUR = 60 * 60_000;
const JUST_UNDER_24H = 24 * HOUR - 1;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

function join(code: string, nickname: string, browserId: string) {
  return server.request(`/api/rooms/${code}/join`, { method: "POST", body: { nickname, browserId } });
}

/**
 * Fixture: a new open room under `code`. Room codes are random, so this is the only way to reuse one
 * on purpose. The partial unique index refuses it while another room with the code is not closed,
 * so it also shows the old room is closed in the database.
 */
async function insertOpenRoom(code: string): Promise<void> {
  const now = server.clock.now();
  await server.db.query("INSERT INTO rooms (code, created_at, last_activity_at) VALUES ($1, $2, $2)", [code, now]);
}

describe("closing a room after 24 hours without activity", () => {
  it("still lets players join just under 24 hours after the last activity", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");

    await server.clock.advance(JUST_UNDER_24H);

    expect((await join(code, "רבקה", "browser-rivka")).status).toBe(200);
  });

  it("rejects joining with room_closed once 24 hours pass without activity", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");

    await server.clock.advance(24 * HOUR);

    const res = await join(code, "רבקה", "browser-rivka");
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: { code: "room_closed" } });
  });

  it("counts every activity: joining again resets the 24 hours, for GET too", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    await server.clock.advance(23 * HOUR);
    await joinOverHttp(server, code, "רבקה", "browser-rivka");

    await server.clock.advance(JUST_UNDER_24H);
    expect((await server.request(`/api/rooms/${code}?browserId=browser-sarah`)).status).toBe(200);

    await server.clock.advance(1);
    const res = await server.request(`/api/rooms/${code}?browserId=browser-sarah`);
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: { code: "room_closed" } });
  });

  it("counts entering the room over the WebSocket as activity", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    await server.clock.advance(23 * HOUR);
    const { ws } = await enterRoom(server, code, "browser-sarah");
    await ws.close();

    await server.clock.advance(23 * HOUR);

    expect((await join(code, "רבקה", "browser-rivka")).status).toBe(200);
  });

  it("rejects room_join with room_closed after 24 hours without activity", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    await server.clock.advance(24 * HOUR);

    const ws = await server.connectWs();
    ws.send({ type: "room_join", code, browserId: "browser-sarah" });

    expect(await ws.next()).toEqual({ type: "error", code: "room_closed", requestType: "room_join" });
  });

  it("frees the code of a closed room for a new room", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    await server.clock.advance(24 * HOUR);
    expect((await join(code, "רבקה", "browser-rivka")).status).toBe(410);

    await insertOpenRoom(code);

    const res = await join(code, "רבקה", "browser-rivka");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ room: { code, status: "open", players: [{ nickname: "רבקה" }] } });
  });
});

describe("closing while players are connected", () => {
  it("tells everyone connected that the room closed, exactly 24 hours after the last activity", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await sarah.next("room_updated"); // Rivka came online

    await server.clock.advance(JUST_UNDER_24H);
    await joinOverHttp(server, code, "דוד", "browser-david");
    const david = (await enterRoom(server, code, "browser-david")).ws;
    expect(await sarah.next("room_updated")).toMatchObject({ type: "room_updated" }); // still open: David came online
    expect(await rivka.next("room_updated")).toMatchObject({ type: "room_updated" });

    await server.clock.advance(24 * HOUR);

    expect(await sarah.next("room_closed")).toEqual({ type: "room_closed" });
    expect(await rivka.next("room_closed")).toEqual({ type: "room_closed" });
    expect(await david.next("room_closed")).toEqual({ type: "room_closed" });
  });

  it("closes an idle room by itself and frees its code, with no one looking it up", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");

    await server.clock.advance(24 * HOUR);

    // No one has looked the room up: only the sweep can have closed it.
    await insertOpenRoom(code);
    expect((await join(code, "רבקה", "browser-rivka")).status).toBe(200);
  });

  it("takes the connections out of the closed room: leaving afterwards tells no one", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await sarah.next("room_updated");
    await settle(sarah); // the other join frames (chat_history, puzzle_current...)

    await server.clock.advance(24 * HOUR);
    expect(await sarah.next("room_closed")).toEqual({ type: "room_closed" });
    expect(await rivka.next("room_closed")).toEqual({ type: "room_closed" });
    await rivka.close();

    sarah.send({ type: "room_join", code, browserId: "browser-sarah" });
    expect(await sarah.next()).toEqual({ type: "error", code: "room_closed", requestType: "room_join" });
  });
});

describe("a server that was asleep", () => {
  it("closes rooms that went idle while it was down as soon as it starts", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    await server.close();
    await server.clock.advance(25 * HOUR); // no server running: nothing is scheduled

    server = await startTestServer({ clock: server.clock, keepData: true });

    // No one has looked the room up: only the startup sweep can have closed it.
    await insertOpenRoom(code);
    expect((await join(code, "רבקה", "browser-rivka")).status).toBe(200);
  });
});
