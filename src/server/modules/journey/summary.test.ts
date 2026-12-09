import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

/**
 * Issue #13, the end screen (S09, user story 27): total time, every puzzle with its solver, and the
 * hints the room used (manual and automatic apart), "יצאתם באיחור" past 45 minutes. Everyone in the
 * room gets it when the room finishes, and anyone who (re)joins afterwards.
 */

const MINUTE = 60_000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** A two-puzzle route: the seven species (zone 1), then the exit gate (zone 5). */
async function seedRoute(): Promise<{ species: string; gate: string }> {
  const species = await seedPuzzle(server, { zone: 1, order: 1, title: "שבעת המינים", acceptedAnswers: ["תמר"] });
  const gate = await seedPuzzle(server, { zone: 5, order: 2, title: "השער הגדול", acceptedAnswers: ["שער"], exit: true });
  return { species, gate };
}

async function enter(code: string, browserId: string): Promise<TestSocket> {
  const { ws } = await enterRoom(server, code, browserId);
  await settle(ws);
  return ws;
}

async function solve(ws: TestSocket, puzzleId: string, answer: string): Promise<void> {
  ws.send({ type: "puzzle_answer", puzzleId, answer });
  expect(await ws.next("puzzle_answer_result")).toMatchObject({ correct: true });
}

/** The journey_summary a browser gets on entering the room. */
async function summaryOnJoin(code: string, browserId: string): Promise<unknown> {
  const { ws } = await enterRoom(server, code, browserId);
  const frame = await ws.next<{ summary: unknown }>("journey_summary");
  ws.close();
  return frame.summary;
}

describe("while the room plays", () => {
  it("sends no summary on join", async () => {
    await seedRoute();
    const { code } = await openRoom(server, "שרה", "browser-sarah");

    expect(await summaryOnJoin(code, "browser-sarah")).toBeNull();
  });

  it("sends no summary after a solve that does not finish the game", async () => {
    const { species } = await seedRoute();
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = await enter(code, "browser-sarah");
    await solve(sarah, species, "תמר");

    expect(await summaryOnJoin(code, "browser-sarah")).toBeNull();
  });
});

describe("when the room gets out", () => {
  it("tells everyone in the room the total time, each puzzle's solver and the hints, in time", async () => {
    const { species, gate } = await seedRoute();
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const sarah = await enter(code, "browser-sarah");
    const rivka = await enter(code, "browser-rivka");
    await settle(sarah);
    sarah.send({ type: "room_start" });
    await sarah.next("room_updated");
    await rivka.next("room_updated");

    // Each puzzle's automatic hint (#8) opens the small hint at half its 5-minute estimate; the
    // players ask for the big hints themselves.
    await server.clock.advance(10 * MINUTE);
    await settle(rivka);
    rivka.send({ type: "hint_request", puzzleId: species, level: 2 });
    expect(await rivka.next("hint_opened")).toMatchObject({ hint: { level: 2, source: "manual" } });
    await solve(sarah, species, "תמר");
    await server.clock.advance(20 * MINUTE);
    await settle(sarah);
    sarah.send({ type: "hint_request", puzzleId: gate, level: 2 });
    expect(await sarah.next("hint_opened")).toMatchObject({ hint: { level: 2, source: "manual" } });
    await solve(rivka, gate, "שער");

    const expected = {
      startedAt: "2026-03-01T10:00:00.000Z",
      finishedAt: "2026-03-01T10:30:00.000Z",
      elapsedMs: 1_800_000,
      late: false,
      solves: [
        { puzzleId: species, zone: 1, title: "שבעת המינים", solvedBy: { nickname: "שרה" }, solvedAt: "2026-03-01T10:10:00.000Z" },
        { puzzleId: gate, zone: 5, title: "השער הגדול", solvedBy: { nickname: "רבקה" }, solvedAt: "2026-03-01T10:30:00.000Z" },
      ],
      hints: { manual: 2, auto: 2 },
    };
    for (const ws of [sarah, rivka]) {
      // After the finished room view, which stops the clock.
      expect((await ws.next("room_updated")).room).toMatchObject({ status: "finished" });
      const frame = await ws.next<{ summary: unknown }>("journey_summary");
      expect(frame.summary).toMatchObject(expected);
    }
  });

  it("says the room got out late after more than 45 minutes", async () => {
    const { species, gate } = await seedRoute();
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = await enter(code, "browser-sarah");
    sarah.send({ type: "room_start" });
    await sarah.next("room_updated");
    await solve(sarah, species, "תמר");
    await server.clock.advance(46 * MINUTE);

    await solve(sarah, gate, "שער");

    expect((await sarah.next<{ summary: unknown }>("journey_summary")).summary).toMatchObject({
      elapsedMs: 2_760_000,
      late: true,
      // The exit puzzle's automatic hint opened while the room was on it; nobody asked for one.
      hints: { manual: 0, auto: 1 },
    });
  });

  it("is in time at exactly 45:00", async () => {
    const { species, gate } = await seedRoute();
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = await enter(code, "browser-sarah");
    sarah.send({ type: "room_start" });
    await sarah.next("room_updated");
    await solve(sarah, species, "תמר");
    await server.clock.advance(45 * MINUTE);

    await solve(sarah, gate, "שער");

    expect((await sarah.next<{ summary: unknown }>("journey_summary")).summary).toMatchObject({ elapsedMs: 2_700_000, late: false });
  });

  it("shows the same summary to a player who rejoins, and to one who joins after the finish", async () => {
    const { species, gate } = await seedRoute();
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = await enter(code, "browser-sarah");
    sarah.send({ type: "room_start" });
    await sarah.next("room_updated");
    await server.clock.advance(50 * MINUTE);
    await solve(sarah, species, "תמר");
    await solve(sarah, gate, "שער");
    const pushed = (await sarah.next<{ summary: unknown }>("journey_summary")).summary;
    sarah.close();
    await server.clock.advance(2 * 60 * MINUTE);

    await joinOverHttp(server, code, "לאה", "browser-leah");

    const expected = {
      elapsedMs: 3_000_000,
      late: true,
      solves: [
        { puzzleId: species, solvedBy: { nickname: "שרה" } },
        { puzzleId: gate, solvedBy: { nickname: "שרה" } },
      ],
    };
    expect(pushed).toMatchObject(expected);
    expect(await summaryOnJoin(code, "browser-sarah")).toEqual(pushed);
    expect(await summaryOnJoin(code, "browser-leah")).toEqual(pushed);
  });

  it("never sends answers or hint texts in the summary", async () => {
    const species = await seedPuzzle(server, {
      zone: 1,
      title: "שבעת המינים",
      acceptedAnswers: ["תשובה-סודית"],
      hints: ["רמז-סודי-1", "רמז-סודי-2", "פתרון-סודי"],
      exit: true,
    });
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const sarah = await enter(code, "browser-sarah");
    await solve(sarah, species, "תשובה-סודית");

    const summary = JSON.stringify(await summaryOnJoin(code, "browser-sarah"));
    expect(summary).toContain("שבעת המינים");
    for (const secret of ["תשובה-סודית", "רמז-סודי-1", "רמז-סודי-2", "פתרון-סודי"]) expect(summary).not.toContain(secret);
  });
});
