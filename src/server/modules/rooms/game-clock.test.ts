import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

/**
 * Issue #6: the shared 45-minute clock (user stories 40-42). The server keeps the start time; every
 * room view carries the clock (`room.clock`), measured by the server, so each browser counts on its
 * own from there. Past 45 minutes the game goes on, and a room that finishes late is marked late.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

type Room = { status: string; clock: Record<string, unknown> };

/** Sarah opens a room and enters it; her join frames are read. */
async function sarahsRoom(): Promise<{ code: string; sarah: TestSocket }> {
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
  await settle(sarah);
  return { code, sarah };
}

/** Starts the journey from `ws` and returns the room everyone was pushed. */
async function start(ws: TestSocket): Promise<Room> {
  ws.send({ type: "room_start" });
  return (await ws.next("room_updated")).room as Room;
}

/** The room a (re)joining browser is shown. */
async function look(code: string, browserId: string): Promise<Room> {
  const { ws, state } = await enterRoom(server, code, browserId);
  ws.close();
  return state.room as Room;
}

/** Answers the current puzzle `puzzleId` from `ws` and waits for the result. */
async function answer(ws: TestSocket, puzzleId: string, text: string) {
  ws.send({ type: "puzzle_answer", puzzleId, answer: text });
  return ws.next("puzzle_answer_result");
}

describe("before the journey starts", () => {
  it("shows a 45-minute clock that has not started", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");

    const room = await look(code, "browser-sarah");

    expect(room.clock).toEqual({
      durationMs: 2_700_000,
      startedAt: null,
      finishedAt: null,
      serverNow: "2026-03-01T10:00:00.000Z",
      elapsedMs: null,
      late: false,
    });
  });

  it("does not start the clock when time passes or players join", async () => {
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    await server.clock.advance(20 * MINUTE);
    await joinOverHttp(server, code, "רבקה", "browser-rivka");

    const room = await look(code, "browser-rivka");

    expect(room.clock).toMatchObject({ startedAt: null, elapsedMs: null, serverNow: "2026-03-01T10:20:00.000Z" });
  });

  it("answers not_in_room to a connection that has not entered a room", async () => {
    const stranger = await server.connectWs();
    stranger.send({ type: "room_start" });
    expect(await stranger.next()).toEqual({ type: "error", code: "not_in_room", requestType: "room_start" });
  });
});

describe("starting the journey", () => {
  it("starts the clock for the whole room by server time, even for a player alone", async () => {
    const { sarah } = await sarahsRoom();
    await server.clock.advance(3 * MINUTE);

    const room = await start(sarah);

    expect(room.status).toBe("open");
    expect(room.clock).toEqual({
      durationMs: 2_700_000,
      startedAt: "2026-03-01T10:03:00.000Z",
      finishedAt: null,
      serverNow: "2026-03-01T10:03:00.000Z",
      elapsedMs: 0,
      late: false,
    });
  });

  it("pushes the same start time to every player in the room", async () => {
    const { code, sarah } = await sarahsRoom();
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await settle(rivka);
    await settle(sarah);

    rivka.send({ type: "room_start" });

    const toSarah = (await sarah.next("room_updated")).room as Room;
    const toRivka = (await rivka.next("room_updated")).room as Room;
    expect(toSarah.clock.startedAt).toBe("2026-03-01T10:00:00.000Z");
    expect(toRivka.clock).toEqual(toSarah.clock);
  });

  it("does not restart the clock: a second start, a late join and a reconnect see the first start time", async () => {
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await server.clock.advance(10 * MINUTE);

    sarah.send({ type: "room_start" });
    // A second press changes nothing; the presser gets the room as it is (in case it missed the start).
    expect(((await sarah.next("room_updated")).room as Room).clock).toMatchObject({
      startedAt: "2026-03-01T10:00:00.000Z",
      elapsedMs: 600_000,
    });
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivkaSees = await look(code, "browser-rivka");
    const sarahSees = await look(code, "browser-sarah");

    for (const room of [rivkaSees, sarahSees]) {
      expect(room.clock).toMatchObject({
        startedAt: "2026-03-01T10:00:00.000Z",
        serverNow: "2026-03-01T10:10:00.000Z",
        elapsedMs: 600_000,
        late: false,
      });
    }
  });

  it("gives every player the same remaining time at the same moment", async () => {
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    await server.clock.advance(44 * MINUTE + 30_000);

    const [a, b] = [await look(code, "browser-sarah"), await look(code, "browser-rivka")];

    expect(a.clock.elapsedMs).toBe(2_670_000);
    expect(b.clock.elapsedMs).toBe(2_670_000);
  });

  it("keeps the room alive: a start at 23 hours is player activity", async () => {
    const { code, sarah } = await sarahsRoom();
    await server.clock.advance(23 * HOUR);
    await start(sarah);
    await server.clock.advance(23 * HOUR);

    const res = await server.request(`/api/rooms/${code}?browserId=browser-sarah`);

    expect(res.status).toBe(200);
    expect((await res.json()).room.status).toBe("open");
  });

  it("tells the HTTP views the clock too", async () => {
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await server.clock.advance(5 * MINUTE);

    const res = await server.request(`/api/rooms/${code}?browserId=browser-sarah`);

    expect((await res.json()).room.clock).toMatchObject({ startedAt: "2026-03-01T10:00:00.000Z", elapsedMs: 300_000 });
  });
});

describe("after 45 minutes", () => {
  it("does not stop the game: answers still count and the room moves on", async () => {
    const first = await seedPuzzle(server, { order: 1, acceptedAnswers: ["מנשה"] });
    const second = await seedPuzzle(server, { order: 2, acceptedAnswers: ["רימון"] });
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await server.clock.advance(50 * MINUTE);

    expect(await answer(sarah, first, "מנשה")).toMatchObject({ correct: true });
    expect((await sarah.next("puzzle_current")).puzzle).toMatchObject({ id: second });

    const room = await look(code, "browser-sarah");
    expect(room.status).toBe("open");
    expect(room.clock).toMatchObject({ elapsedMs: 3_000_000, late: true, finishedAt: null });
  });

  it("is not late at exactly 45:00", async () => {
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await server.clock.advance(45 * MINUTE);

    expect((await look(code, "browser-sarah")).clock).toMatchObject({ elapsedMs: 2_700_000, late: false });
  });
});

describe("finishing", () => {
  it("marks a room that got out after 45 minutes late, with its total time", async () => {
    const only = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"] });
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await server.clock.advance(52 * MINUTE + 7_000);

    await answer(sarah, only, "ירושלים");
    const room = (await sarah.next("room_updated")).room as Room;

    expect(room.status).toBe("finished");
    expect(room.clock).toEqual({
      durationMs: 2_700_000,
      startedAt: "2026-03-01T10:00:00.000Z",
      finishedAt: "2026-03-01T10:52:07.000Z",
      serverNow: "2026-03-01T10:52:07.000Z",
      elapsedMs: 3_127_000,
      late: true,
    });
    expect(JSON.stringify(room)).not.toContain("ירושלים");

    // The result stays: the clock stops at the finish.
    await server.clock.advance(2 * HOUR);
    expect((await look(code, "browser-sarah")).clock).toMatchObject({ elapsedMs: 3_127_000, late: true });
  });

  it("does not mark a room that got out in time", async () => {
    const only = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"] });
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await server.clock.advance(30 * MINUTE);

    await answer(sarah, only, "ירושלים");
    await server.clock.advance(30 * MINUTE);

    const room = await look(code, "browser-sarah");
    expect(room.status).toBe("finished");
    expect(room.clock).toMatchObject({ finishedAt: "2026-03-01T10:30:00.000Z", elapsedMs: 1_800_000, late: false });
  });

  it("starts the clock at the first solve when nobody pressed start, so a finished room always has a time", async () => {
    const first = await seedPuzzle(server, { order: 1, acceptedAnswers: ["מנשה"] });
    const second = await seedPuzzle(server, { order: 2, acceptedAnswers: ["רימון"] });
    const { code, sarah } = await sarahsRoom();
    await server.clock.advance(5 * MINUTE);
    await answer(sarah, first, "מנשה");
    await server.clock.advance(46 * MINUTE);
    await answer(sarah, second, "רימון");

    const room = await look(code, "browser-sarah");
    expect(room.clock).toMatchObject({ startedAt: "2026-03-01T10:05:00.000Z", elapsedMs: 2_760_000, late: true });
  });

  it("pushes the clock to the whole room when the first solve starts it, so nobody keeps the start panel", async () => {
    const first = await seedPuzzle(server, { order: 1, acceptedAnswers: ["מנשה"] });
    const second = await seedPuzzle(server, { order: 2, acceptedAnswers: ["רימון"] });
    const { code, sarah } = await sarahsRoom();
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await settle(rivka);
    await settle(sarah);
    await server.clock.advance(5 * MINUTE);

    await answer(sarah, first, "מנשה");

    const pushed = await rivka.next("room_updated");
    expect(pushed.room).toMatchObject({ status: "open", clock: { startedAt: "2026-03-01T10:05:00.000Z", elapsedMs: 0 } });
    // Once the clock runs, a solve does not push the room again: the next room frame is the finish.
    await answer(sarah, second, "רימון");
    expect((await rivka.next("room_updated")).room).toMatchObject({ status: "finished" });
  });

  it("cannot start a room again once it finished", async () => {
    const only = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"] });
    const { code, sarah } = await sarahsRoom();
    await start(sarah);
    await server.clock.advance(10 * MINUTE);
    await answer(sarah, only, "ירושלים");
    await server.clock.advance(10 * MINUTE);

    sarah.send({ type: "room_start" });
    await settle(sarah);

    expect((await look(code, "browser-sarah")).clock).toMatchObject({
      startedAt: "2026-03-01T10:00:00.000Z",
      elapsedMs: 600_000,
    });
  });
});
