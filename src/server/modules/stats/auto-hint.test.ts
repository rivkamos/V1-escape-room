import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** Sarah's room, entered and (unless `start: false`) started at the current clock time; join frames read. */
async function sarahsRoom(options: { start?: boolean } = {}): Promise<{ code: string; sarah: TestSocket }> {
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
  await settle(sarah);
  if (options.start !== false) {
    sarah.send({ type: "room_start" });
    await sarah.next("room_updated");
    await settle(sarah);
  }
  return { code, sarah };
}

/** Shows that nothing was pushed to `ws` since its last frame: the next frame is the probe's answer. */
async function expectNothingPushed(ws: TestSocket): Promise<void> {
  ws.send({ type: "settle_probe" });
  expect(await ws.next()).toMatchObject({ type: "error", requestType: "settle_probe" });
}

async function solve(ws: TestSocket, puzzleId: string, answer: string): Promise<void> {
  ws.send({ type: "puzzle_answer", puzzleId, answer });
  expect(await ws.next("puzzle_answer_result")).toMatchObject({ puzzleId, correct: true });
  await settle(ws);
}

function autoHint(puzzleId: string, text: string, openedAt: string) {
  return {
    type: "hint_opened",
    hint: { puzzleId, level: 1, text, source: "auto", openedBy: null, openedAt },
  };
}

describe("automatic hint", () => {
  it("opens the small hint for the whole room at half the estimated time", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300, hints: ["קטן", "גדול", "פתרון"] });
    const { code, sarah } = await sarahsRoom();
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await settle(rivka);
    await settle(sarah);

    await server.clock.advance(149 * SECOND);
    await expectNothingPushed(sarah);

    await server.clock.advance(1 * SECOND);
    const expected = autoHint(id, "קטן", "2026-03-01T10:02:30.000Z");
    expect(await sarah.next()).toEqual(expected);
    expect(await rivka.next()).toEqual(expected);

    // Once per puzzle: the big hint and the solution open only on request.
    await server.clock.advance(2 * HOUR);
    await expectNothingPushed(sarah);
  });

  it("opens at half the measured average once 20 rooms solved the puzzle", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300 });
    for (let i = 1; i <= 20; i++) {
      const { code } = await openRoom(server, `שחקן${i}`, `browser-${i}`);
      const { ws } = await enterRoom(server, code, `browser-${i}`);
      ws.send({ type: "room_start" });
      await ws.next("room_updated");
      await server.clock.advance(10 * MINUTE);
      await solve(ws, id, "ירושלים");
      await ws.close();
    }
    const start = server.clock.now().getTime();
    const { sarah } = await sarahsRoom();

    // Half the estimate (150 s) is no longer the rule: half the measured 600 s is.
    await server.clock.advance(150 * SECOND);
    await expectNothingPushed(sarah);
    await server.clock.advance(150 * SECOND);
    expect(await sarah.next()).toEqual(autoHint(id, "רמז קטן", new Date(start + 300 * SECOND).toISOString()));
  });

  it("does not open for a puzzle solved first, and times the next puzzle from that solve", async () => {
    const first = await seedPuzzle(server, { order: 1, acceptedAnswers: ["ירושלים"], estimatedSeconds: 300 });
    const second = await seedPuzzle(server, { order: 2, acceptedAnswers: ["בבל"], estimatedSeconds: 400, hints: ["קטן-2", "ב", "ג"] });
    const { sarah } = await sarahsRoom();

    await server.clock.advance(100 * SECOND);
    await solve(sarah, first, "ירושלים");

    // 10:01:40 + half of 400 s = 10:05:00; nothing for the first puzzle at 10:02:30.
    await server.clock.advance(199 * SECOND);
    await expectNothingPushed(sarah);
    await server.clock.advance(1 * SECOND);
    expect(await sarah.next()).toEqual(autoHint(second, "קטן-2", "2026-03-01T10:05:00.000Z"));
  });

  it("follows the room to another puzzle when its puzzle leaves the game", async () => {
    const first = await seedPuzzle(server, { order: 1, estimatedSeconds: 300 });
    const second = await seedPuzzle(server, { order: 2, estimatedSeconds: 400, hints: ["קטן-2", "ב", "ג"] });
    const { sarah } = await sarahsRoom();
    // Fixture: the admin takes the first puzzle out of the game.
    await server.db.query("UPDATE puzzles SET status = 'rejected' WHERE id = $1", [first]);

    // At 10:02:30 the first puzzle's hint is due, but the room is now on the second: due at 10:03:20.
    await server.clock.advance(150 * SECOND);
    await expectNothingPushed(sarah);
    await server.clock.advance(50 * SECOND);
    expect(await sarah.next()).toEqual(autoHint(second, "קטן-2", "2026-03-01T10:03:20.000Z"));
  });

  it("does not open after the room finished", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300 });
    const { sarah } = await sarahsRoom();
    await server.clock.advance(60 * SECOND);
    await solve(sarah, id, "ירושלים");

    await server.clock.advance(HOUR);
    await expectNothingPushed(sarah);
  });

  it("does not open before the game started", async () => {
    await seedPuzzle(server, { estimatedSeconds: 300 });
    const { sarah } = await sarahsRoom({ start: false });

    await server.clock.advance(HOUR);
    await expectNothingPushed(sarah);
  });

  it("does not open when a player already asked for the small hint", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300 });
    const { sarah } = await sarahsRoom();
    await server.clock.advance(10 * SECOND);
    sarah.send({ type: "hint_request", puzzleId: id, level: 1 });
    expect(await sarah.next()).toMatchObject({ type: "hint_opened", hint: { level: 1, source: "manual" } });

    await server.clock.advance(HOUR);
    await expectNothingPushed(sarah);
  });

  it("shows players who join later the automatic hint in hint_list", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300 });
    const { code, sarah } = await sarahsRoom();
    await server.clock.advance(150 * SECOND);
    await sarah.next("hint_opened");

    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    expect(await rivka.next("hint_list")).toEqual({
      type: "hint_list",
      puzzleId: id,
      hints: [{ puzzleId: id, level: 1, text: "רמז קטן", source: "auto", openedBy: null, openedAt: "2026-03-01T10:02:30.000Z" }],
    });
  });

  it("catches up after the server slept: an overdue hint opens when it starts again", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300 });
    const { code } = await sarahsRoom();
    await server.clock.advance(60 * SECOND);
    await server.close();

    // Asleep from 10:01 to 10:11: the hint fell due at 10:02:30 with no server to open it.
    await server.clock.advance(10 * MINUTE);
    server = await startTestServer({ clock: server.clock, keepData: true });

    const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
    expect(await sarah.next("hint_list")).toEqual({
      type: "hint_list",
      puzzleId: id,
      hints: [{ puzzleId: id, level: 1, text: "רמז קטן", source: "auto", openedBy: null, openedAt: "2026-03-01T10:11:00.000Z" }],
    });
  });

  it("keeps the schedule across a restart when the hint is not due yet", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300 });
    const { code } = await sarahsRoom();
    await server.clock.advance(60 * SECOND);
    await server.close();
    server = await startTestServer({ clock: server.clock, keepData: true });
    const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
    await settle(sarah);

    await server.clock.advance(90 * SECOND);
    expect(await sarah.next()).toEqual(autoHint(id, "רמז קטן", "2026-03-01T10:02:30.000Z"));
  });

  it("does not keep the room alive: it still closes 24 hours after the last player activity", async () => {
    await seedPuzzle(server, { estimatedSeconds: 300 });
    const { sarah } = await sarahsRoom();

    await server.clock.advance(150 * SECOND);
    expect(await sarah.next()).toMatchObject({ type: "hint_opened", hint: { source: "auto" } });

    // The last activity was the start at 10:00, not the hint at 10:02:30.
    await server.clock.set("2026-03-02T10:00:00.000Z");
    expect(await sarah.next()).toEqual({ type: "room_closed" });
  });

  it("never opens in a room that closed first", async () => {
    // Half of two days is past the 24-hour close.
    await seedPuzzle(server, { estimatedSeconds: 2 * 24 * 3600 });
    const { sarah } = await sarahsRoom();

    // The next frame is the close, not a hint; the timer due after it finds the room closed.
    await server.clock.advance(48 * HOUR);
    expect(await sarah.next()).toEqual({ type: "room_closed" });
  });
});
