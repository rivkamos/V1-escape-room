import { afterEach, beforeEach, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

/**
 * Answers are recorded in `events` (for stats). Nothing reads them back over the API yet (stats is a
 * later issue), so these tests read the table: the one exception to "assert through HTTP/WS" in this
 * module. Answers also keep the room alive (24h close), checked through HTTP.
 */

const HOUR = 60 * 60_000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

it("records each answer as a correct_answer or wrong_attempt event, with room, player, puzzle and time", async () => {
  const puzzleId = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"] });
  const { code, playerId } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");

  await server.clock.advance(60_000);
  ws.send({ type: "puzzle_answer", puzzleId, answer: "חברון" });
  await ws.next("puzzle_answer_result");
  await server.clock.advance(30_000);
  ws.send({ type: "puzzle_answer", puzzleId, answer: "ירושלים" });
  await ws.next("puzzle_answer_result");

  const { rows } = await server.db.query(
    `SELECT r.code, e.player_id, e.puzzle_id, e.type, e.hint_level, e.created_at
     FROM events e JOIN rooms r ON r.id = e.room_id ORDER BY e.id`,
  );
  expect(rows).toEqual([
    {
      code,
      player_id: playerId,
      puzzle_id: puzzleId,
      type: "wrong_attempt",
      hint_level: null,
      created_at: new Date("2026-03-01T10:01:00.000Z"),
    },
    {
      code,
      player_id: playerId,
      puzzle_id: puzzleId,
      type: "correct_answer",
      hint_level: null,
      created_at: new Date("2026-03-01T10:01:30.000Z"),
    },
  ]);
});

it("records nothing for a refused answer", async () => {
  const puzzleId = await seedPuzzle(server);
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");

  ws.send({ type: "puzzle_answer", puzzleId, answer: 7 });
  await ws.next("error");

  const { rows } = await server.db.query("SELECT 1 FROM events");
  expect(rows).toEqual([]);
});

it("counts every answer as room activity: an answer at 23 hours keeps the room open 23 hours later", async () => {
  const puzzleId = await seedPuzzle(server);
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");

  await server.clock.advance(23 * HOUR);
  ws.send({ type: "puzzle_answer", puzzleId, answer: "חברון" });
  await ws.next("puzzle_answer_result");
  await server.clock.advance(23 * HOUR);

  const res = await server.request(`/api/rooms/${code}/join`, {
    method: "POST",
    body: { nickname: "רבקה", browserId: "browser-rivka" },
  });
  expect(res.status).toBe(200);
});
