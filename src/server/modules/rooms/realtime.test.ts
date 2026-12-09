import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import * as rooms from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

const openRoom = (nickname: string, browserId: string) => rooms.openRoom(server, nickname, browserId);
const joinOverHttp = (code: string, nickname: string, browserId: string) => rooms.joinOverHttp(server, code, nickname, browserId);
const connect = (code: string, browserId: string) => rooms.enterRoom(server, code, browserId);

/** The 45-minute clock of a room nobody started yet (issue #6), as the server sees it at 10:00. */
const NOT_STARTED = {
  durationMs: 2_700_000,
  startedAt: null,
  finishedAt: null,
  serverNow: "2026-03-01T10:00:00.000Z",
  elapsedMs: null,
  late: false,
};

describe("room_join", () => {
  it("sends the full room state to the player who connects", async () => {
    const { code, playerId } = await openRoom("שרה", "browser-sarah");

    const { state } = await connect(code.toLowerCase(), "browser-sarah");

    expect(state).toEqual({
      type: "room_state",
      room: { code, status: "open", players: [{ id: playerId, nickname: "שרה", online: true }], clock: NOT_STARTED },
      player: { id: playerId, nickname: "שרה", online: true },
    });
  });

  it("shows a player who connects to everyone already in the room, without a refresh", async () => {
    const { code, playerId: sarahId } = await openRoom("שרה", "browser-sarah");
    const sarah = (await connect(code, "browser-sarah")).ws;
    const rivkaId = await joinOverHttp(code, "רבקה", "browser-rivka");

    const { state } = await connect(code, "browser-rivka");

    const expectedRoom = {
      code,
      status: "open",
      clock: NOT_STARTED,
      players: [
        { id: sarahId, nickname: "שרה", online: true },
        { id: rivkaId, nickname: "רבקה", online: true },
      ],
    };
    expect(await sarah.next("room_updated")).toEqual({ type: "room_updated", room: expectedRoom });
    expect(state).toEqual({ type: "room_state", room: expectedRoom, player: { id: rivkaId, nickname: "רבקה", online: true } });
  });

  it("answers a browser that has not joined the room with not_in_room, and does not let it in", async () => {
    const { code } = await openRoom("שרה", "browser-sarah");
    const sarah = (await connect(code, "browser-sarah")).ws;
    const stranger = await server.connectWs();

    stranger.send({ type: "room_join", code, browserId: "browser-stranger" });

    expect(await stranger.next("error")).toEqual({ type: "error", code: "not_in_room", requestType: "room_join" });
    // Sarah heard nothing about the stranger: the next thing she gets is a real join.
    await joinOverHttp(code, "רבקה", "browser-rivka");
    await connect(code, "browser-rivka");
    expect(((await sarah.next("room_updated")).room as { players: unknown[] }).players).toHaveLength(2);
  });

  it("answers unknown and closed rooms and malformed frames with error codes", async () => {
    const { code } = await openRoom("שרה", "browser-sarah");
    const ws = await server.connectWs();

    ws.send({ type: "room_join", code: "QQQQQ", browserId: "browser-sarah" });
    expect(await ws.next("error")).toEqual({ type: "error", code: "room_not_found", requestType: "room_join" });

    ws.send({ type: "room_join", browserId: "browser-sarah" });
    expect(await ws.next("error")).toEqual({ type: "error", code: "bad_request", requestType: "room_join" });

    ws.send({ type: "room_join", code, browserId: "" });
    expect(await ws.next("error")).toEqual({ type: "error", code: "invalid_browser_id", requestType: "room_join" });

    await server.db.query("UPDATE rooms SET status = 'closed' WHERE code = $1", [code]);
    ws.send({ type: "room_join", code, browserId: "browser-sarah" });
    expect(await ws.next("error")).toEqual({ type: "error", code: "room_closed", requestType: "room_join" });
  });
});

describe("leaving and reconnecting", () => {
  it("shows a player who disconnects as offline to everyone else, and the room keeps going", async () => {
    const { code, playerId: sarahId } = await openRoom("שרה", "browser-sarah");
    const rivkaId = await joinOverHttp(code, "רבקה", "browser-rivka");
    const sarah = (await connect(code, "browser-sarah")).ws;
    const rivka = (await connect(code, "browser-rivka")).ws;
    await sarah.next("room_updated"); // Rivka came online

    await rivka.close();

    expect(await sarah.next("room_updated")).toEqual({
      type: "room_updated",
      room: {
        code,
        status: "open",
        clock: NOT_STARTED,
        players: [
          { id: sarahId, nickname: "שרה", online: true },
          { id: rivkaId, nickname: "רבקה", online: false },
        ],
      },
    });
    // The room is still open: someone new can join, and Sarah sees her.
    const leahId = await joinOverHttp(code, "לאה", "browser-leah");
    await connect(code, "browser-leah");
    expect(((await sarah.next("room_updated")).room as { players: unknown[] }).players).toContainEqual({
      id: leahId,
      nickname: "לאה",
      online: true,
    });
  });

  it("gives a player who reconnects the full state again, with the same player id and nickname", async () => {
    const { code, playerId: sarahId } = await openRoom("שרה", "browser-sarah");
    const rivkaId = await joinOverHttp(code, "רבקה", "browser-rivka");
    const sarah = (await connect(code, "browser-sarah")).ws;
    const firstRivka = (await connect(code, "browser-rivka")).ws;
    await firstRivka.close();
    await sarah.next("room_updated"); // Rivka came online
    await sarah.next("room_updated"); // Rivka went offline

    const { state } = await connect(code, "browser-rivka");

    const expectedRoom = {
      code,
      status: "open",
      clock: NOT_STARTED,
      players: [
        { id: sarahId, nickname: "שרה", online: true },
        { id: rivkaId, nickname: "רבקה", online: true },
      ],
    };
    expect(state).toEqual({ type: "room_state", room: expectedRoom, player: { id: rivkaId, nickname: "רבקה", online: true } });
    expect(await sarah.next("room_updated")).toEqual({ type: "room_updated", room: expectedRoom });
  });

  it("keeps a player online while another of their tabs is still open", async () => {
    const { code, playerId: sarahId } = await openRoom("שרה", "browser-sarah");
    const rivkaId = await joinOverHttp(code, "רבקה", "browser-rivka");
    const rivka = (await connect(code, "browser-rivka")).ws;
    const firstTab = (await connect(code, "browser-sarah")).ws;
    await connect(code, "browser-sarah");
    await rivka.next("room_updated"); // Sarah's first tab
    await rivka.next("room_updated"); // Sarah's second tab

    await firstTab.close();
    // Leah joining is the next update Rivka gets, and it still shows Sarah online.
    await joinOverHttp(code, "לאה", "browser-leah");
    const leah = await connect(code, "browser-leah");

    expect((await rivka.next("room_updated")).room).toEqual({
      code,
      status: "open",
      clock: NOT_STARTED,
      players: [
        { id: sarahId, nickname: "שרה", online: true },
        { id: rivkaId, nickname: "רבקה", online: true },
        { id: (leah.state.player as { id: string }).id, nickname: "לאה", online: true },
      ],
    });
  });

  it("lets a player join after the game has started", async () => {
    const { code } = await openRoom("שרה", "browser-sarah");
    await server.db.query(
      "UPDATE rooms SET game_started_at = $2, current_puzzle_started_at = $2 WHERE code = $1",
      [code, "2026-03-01T09:40:00.000Z"],
    );
    const sarah = (await connect(code, "browser-sarah")).ws;

    const rivkaId = await joinOverHttp(code, "רבקה", "browser-rivka");
    const { state } = await connect(code, "browser-rivka");

    expect(state.player).toEqual({ id: rivkaId, nickname: "רבקה", online: true });
    expect(((await sarah.next("room_updated")).room as { players: unknown[] }).players).toContainEqual({
      id: rivkaId,
      nickname: "רבקה",
      online: true,
    });
  });
});

describe("room isolation", () => {
  it("sends a room's updates only to that room", async () => {
    const first = await openRoom("שרה", "browser-sarah");
    const second = await openRoom("משה", "browser-moshe");
    const sarah = (await connect(first.code, "browser-sarah")).ws;
    const moshe = (await connect(second.code, "browser-moshe")).ws;

    // Something happens in the second room...
    await joinOverHttp(second.code, "דוד", "browser-david");
    await connect(second.code, "browser-david");
    expect(((await moshe.next("room_updated")).room as { code: string }).code).toBe(second.code);
    // ...then in the first: that is the first room update Sarah gets. (Other modules' join frames,
    // e.g. chat_history, may come before it, so ask for room_updated by type.)
    await joinOverHttp(first.code, "רבקה", "browser-rivka");
    await connect(first.code, "browser-rivka");

    expect(await sarah.next("room_updated")).toMatchObject({ type: "room_updated", room: { code: first.code } });
  });

  it("moves a connection that joins another room out of the first one", async () => {
    const first = await openRoom("שרה", "browser-sarah");
    const second = await openRoom("משה", "browser-moshe");
    await joinOverHttp(second.code, "שרה", "browser-sarah");
    const moshe = (await connect(second.code, "browser-moshe")).ws;
    await joinOverHttp(first.code, "רבקה", "browser-rivka");
    const rivka = (await connect(first.code, "browser-rivka")).ws;
    const sarah = (await connect(first.code, "browser-sarah")).ws;
    await rivka.next("room_updated"); // Sarah came online in the first room

    sarah.send({ type: "room_join", code: second.code, browserId: "browser-sarah" });

    expect(await sarah.next("room_state")).toMatchObject({ room: { code: second.code } });
    expect(await rivka.next("room_updated")).toMatchObject({
      room: { code: first.code, players: [{ nickname: "שרה", online: false }, { nickname: "רבקה", online: true }] },
    });
    expect(await moshe.next("room_updated")).toMatchObject({
      room: { code: second.code, players: [{ nickname: "משה", online: true }, { nickname: "שרה", online: true }] },
    });
  });
});

describe("joining the same room twice on one connection", () => {
  it("never shows the player offline in between", async () => {
    const { code } = await openRoom("שרה", "browser-sarah");
    await joinOverHttp(code, "רבקה", "browser-rivka");
    const rivka = (await connect(code, "browser-rivka")).ws;
    const sarah = (await connect(code, "browser-sarah")).ws;
    await rivka.next("room_updated"); // Sarah came online

    sarah.send({ type: "room_join", code, browserId: "browser-sarah" });
    await sarah.next("room_state");

    expect(await rivka.next("room_updated")).toMatchObject({
      room: { players: [{ nickname: "שרה", online: true }, { nickname: "רבקה", online: true }] },
    });
  });
});

describe("GET /api/rooms/:code", () => {
  it("reports who is online", async () => {
    const { code, playerId: sarahId } = await openRoom("שרה", "browser-sarah");
    const rivkaId = await joinOverHttp(code, "רבקה", "browser-rivka");
    await connect(code, "browser-rivka");

    const res = await server.request(`/api/rooms/${code}?browserId=browser-sarah`);

    expect((await res.json()).room.players).toEqual([
      { id: sarahId, nickname: "שרה", online: false },
      { id: rivkaId, nickname: "רבקה", online: true },
    ]);
  });
});
