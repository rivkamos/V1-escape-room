import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

const HOUR = 60 * 60_000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** Two puzzles in the game; Sarah and Rivka are in one room, both online, with the join frames read. */
async function twoPlayers(): Promise<{
  code: string;
  first: string;
  second: string;
  sarahId: string;
  rivkaId: string;
  sarah: TestSocket;
  rivka: TestSocket;
}> {
  const first = await seedPuzzle(server, { order: 1, acceptedAnswers: ["ירושלים"], hints: ["קטן-1", "גדול-1", "פתרון-1"] });
  const second = await seedPuzzle(server, { order: 2, acceptedAnswers: ["בבל"], hints: ["קטן-2", "גדול-2", "פתרון-2"] });
  const { code, playerId: sarahId } = await openRoom(server, "שרה", "browser-sarah");
  const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
  const rivkaId = await joinOverHttp(server, code, "רבקה", "browser-rivka");
  const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
  await settle(sarah);
  await settle(rivka);
  return { code, first, second, sarahId, rivkaId, sarah, rivka };
}

describe("hint_request", () => {
  it("opens the small hint for the whole room, with its level, who opened it and when", async () => {
    const { first, sarahId, sarah, rivka } = await twoPlayers();
    await server.clock.advance(5 * 60_000);

    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });

    const expected = {
      type: "hint_opened",
      hint: {
        puzzleId: first,
        level: 1,
        text: "קטן-1",
        source: "manual",
        openedBy: { id: sarahId, nickname: "שרה" },
        openedAt: "2026-03-01T10:05:00.000Z",
      },
    };
    expect(await sarah.next()).toEqual(expected);
    expect(await rivka.next()).toEqual(expected);
  });

  it("opens the levels in order: small, big, then the full solution", async () => {
    const { first, rivkaId, sarah, rivka } = await twoPlayers();

    sarah.send({ type: "hint_request", puzzleId: first, level: 2 });
    expect(await sarah.next()).toEqual({ type: "error", code: "hint_locked", requestType: "hint_request" });
    sarah.send({ type: "hint_request", puzzleId: first, level: 3 });
    expect(await sarah.next()).toEqual({ type: "error", code: "hint_locked", requestType: "hint_request" });

    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    expect(await rivka.next()).toMatchObject({ type: "hint_opened", hint: { level: 1, text: "קטן-1" } });
    expect(await sarah.next()).toMatchObject({ type: "hint_opened", hint: { level: 1 } });
    sarah.send({ type: "hint_request", puzzleId: first, level: 3 });
    expect(await sarah.next()).toEqual({ type: "error", code: "hint_locked", requestType: "hint_request" });

    rivka.send({ type: "hint_request", puzzleId: first, level: 2 });
    expect(await sarah.next()).toMatchObject({
      type: "hint_opened",
      hint: { level: 2, text: "גדול-1", openedBy: { id: rivkaId, nickname: "רבקה" } },
    });
    rivka.send({ type: "hint_request", puzzleId: first, level: 3 });
    expect(await sarah.next()).toMatchObject({ type: "hint_opened", hint: { level: 3, text: "פתרון-1", source: "manual" } });
  });

  it("opens a hint once when it is requested again: the requester just gets the opened hints", async () => {
    const { first, sarahId, sarah, rivka } = await twoPlayers();
    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    await sarah.next("hint_opened");
    await rivka.next("hint_opened");
    await server.clock.advance(60_000);

    rivka.send({ type: "hint_request", puzzleId: first, level: 1 });

    expect(await rivka.next()).toEqual({
      type: "hint_list",
      puzzleId: first,
      hints: [
        {
          puzzleId: first,
          level: 1,
          text: "קטן-1",
          source: "manual",
          openedBy: { id: sarahId, nickname: "שרה" },
          openedAt: "2026-03-01T10:00:00.000Z",
        },
      ],
    });
    // Nothing was pushed to Sarah: the next frame she gets is the next hint.
    rivka.send({ type: "hint_request", puzzleId: first, level: 2 });
    expect(await sarah.next()).toMatchObject({ type: "hint_opened", hint: { level: 2 } });
  });

  it("opens a hint once when two players ask for it at the same moment", async () => {
    const { first, sarah, rivka } = await twoPlayers();

    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    rivka.send({ type: "hint_request", puzzleId: first, level: 1 });

    expect(await sarah.next("hint_opened")).toMatchObject({ hint: { level: 1 } });
    expect(await rivka.next("hint_opened")).toMatchObject({ hint: { level: 1 } });
    // The second request found the hint open: one of them got the list too, and no second hint_opened.
    sarah.send({ type: "hint_request", puzzleId: first, level: 2 });
    for (const ws of [sarah, rivka]) {
      for (;;) {
        const frame = await ws.next();
        if (frame.type === "hint_list") continue;
        expect(frame).toMatchObject({ type: "hint_opened", hint: { level: 2 } });
        break;
      }
    }
  });

  it("gives hints only for the room's current puzzle", async () => {
    const { first, second, sarah, rivka } = await twoPlayers();

    sarah.send({ type: "hint_request", puzzleId: second, level: 1 });
    expect(await sarah.next()).toEqual({ type: "error", code: "puzzle_not_current", requestType: "hint_request" });

    rivka.send({ type: "puzzle_answer", puzzleId: first, answer: "ירושלים" });
    expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: second } });
    await settle(sarah);
    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    expect(await sarah.next()).toEqual({ type: "error", code: "puzzle_not_current", requestType: "hint_request" });

    sarah.send({ type: "hint_request", puzzleId: second, level: 1 });
    expect(await sarah.next()).toMatchObject({ type: "hint_opened", hint: { puzzleId: second, level: 1, text: "קטן-2" } });
  });

  it("gives no hint once the room solved every puzzle", async () => {
    const puzzleId = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"] });
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
    await settle(sarah);
    sarah.send({ type: "puzzle_answer", puzzleId, answer: "ירושלים" });
    expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: null });
    await settle(sarah);

    sarah.send({ type: "hint_request", puzzleId, level: 1 });

    expect(await sarah.next()).toEqual({ type: "error", code: "puzzle_not_current", requestType: "hint_request" });
  });

  it("starts each puzzle with no hints open", async () => {
    const { first, second, sarah, rivka } = await twoPlayers();
    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    await rivka.next("hint_opened");
    rivka.send({ type: "puzzle_answer", puzzleId: first, answer: "ירושלים" });
    await sarah.next("puzzle_current");

    sarah.send({ type: "hint_request", puzzleId: second, level: 2 });

    expect(await sarah.next("error")).toEqual({ type: "error", code: "hint_locked", requestType: "hint_request" });
  });

  it.each([
    ["no puzzle id", { level: 1 }],
    ["a puzzle id that is not a uuid", { puzzleId: "abc", level: 1 }],
    ["no level", { puzzleId: "00000000-0000-4000-8000-000000000000" }],
    ["level 0", { puzzleId: "00000000-0000-4000-8000-000000000000", level: 0 }],
    ["level 4", { puzzleId: "00000000-0000-4000-8000-000000000000", level: 4 }],
    ["a level as text", { puzzleId: "00000000-0000-4000-8000-000000000000", level: "1" }],
    ["a fractional level", { puzzleId: "00000000-0000-4000-8000-000000000000", level: 1.5 }],
  ])("refuses a request with %s", async (_name, fields) => {
    const { sarah } = await twoPlayers();

    sarah.send({ type: "hint_request", ...fields });

    expect(await sarah.next()).toEqual({ type: "error", code: "bad_request", requestType: "hint_request" });
  });

  it("refuses a connection that has not joined a room", async () => {
    const puzzleId = await seedPuzzle(server);
    const ws = await server.connectWs();

    ws.send({ type: "hint_request", puzzleId, level: 1 });

    expect(await ws.next()).toEqual({ type: "error", code: "not_in_room", requestType: "hint_request" });
  });
});

describe("opened hints on join", () => {
  it("sends a player who joins late or rejoins the opened hints of the current puzzle", async () => {
    const { code, first, sarahId, rivkaId, sarah, rivka } = await twoPlayers();
    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    await rivka.next("hint_opened");
    await server.clock.advance(2 * 60_000);
    rivka.send({ type: "hint_request", puzzleId: first, level: 2 });
    expect(await rivka.next("hint_opened")).toMatchObject({ hint: { level: 2 } });

    await joinOverHttp(server, code, "לאה", "browser-leah");
    const leah = await server.connectWs();
    leah.send({ type: "room_join", code, browserId: "browser-leah" });

    const expected = {
      type: "hint_list",
      puzzleId: first,
      hints: [
        {
          puzzleId: first,
          level: 1,
          text: "קטן-1",
          source: "manual",
          openedBy: { id: sarahId, nickname: "שרה" },
          openedAt: "2026-03-01T10:00:00.000Z",
        },
        {
          puzzleId: first,
          level: 2,
          text: "גדול-1",
          source: "manual",
          openedBy: { id: rivkaId, nickname: "רבקה" },
          openedAt: "2026-03-01T10:02:00.000Z",
        },
      ],
    };
    expect(await leah.next("hint_list")).toEqual(expected);

    sarah.send({ type: "room_join", code, browserId: "browser-sarah" });
    expect(await sarah.next("hint_list")).toEqual(expected);
  });

  it("sends an empty list for a new puzzle, and for a room with no puzzle", async () => {
    const { code, first, second, sarah, rivka } = await twoPlayers();
    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    await rivka.next("hint_opened");
    rivka.send({ type: "puzzle_answer", puzzleId: first, answer: "ירושלים" });
    await sarah.next("puzzle_current");

    sarah.send({ type: "room_join", code, browserId: "browser-sarah" });
    expect(await sarah.next("hint_list")).toEqual({ type: "hint_list", puzzleId: second, hints: [] });
    await settle(sarah);

    rivka.send({ type: "puzzle_answer", puzzleId: second, answer: "בבל" });
    await sarah.next("puzzle_current");
    sarah.send({ type: "room_join", code, browserId: "browser-sarah" });
    expect(await sarah.next("hint_list")).toEqual({ type: "hint_list", puzzleId: null, hints: [] });
  });

  it("keeps the opened hints when the server restarts", async () => {
    const { code, first, sarah } = await twoPlayers();
    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    await sarah.next("hint_opened");
    await server.close();
    server = await startTestServer({ clock: server.clock, keepData: true });

    const again = (await enterRoom(server, code, "browser-sarah")).ws;

    expect(await again.next("hint_list")).toMatchObject({ puzzleId: first, hints: [{ level: 1, text: "קטן-1" }] });
  });
});

describe("hints and the 24-hour close", () => {
  it("counts a hint request as activity that keeps the room open", async () => {
    const { code, first, sarah } = await twoPlayers();
    await server.clock.advance(23 * HOUR);

    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });
    await sarah.next("hint_opened");
    await server.clock.advance(23 * HOUR);

    expect((await server.request(`/api/rooms/${code}?browserId=browser-sarah`)).status).toBe(200);
  });

  it("refuses a hint request once the room has closed", async () => {
    const { code, first, sarah } = await twoPlayers();
    await server.clock.advance(24 * HOUR);
    await sarah.next("room_closed");

    sarah.send({ type: "hint_request", puzzleId: first, level: 1 });

    // Her connection left the closed room: nothing is opened or published.
    expect(await sarah.next()).toEqual({ type: "error", code: "not_in_room", requestType: "hint_request" });
    expect((await server.request(`/api/rooms/${code}?browserId=browser-sarah`)).status).toBe(410);
  });
});
