import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** One player in a room whose current puzzle accepts "ירושלים". */
async function soloRoom() {
  const puzzleId = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"] });
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");
  await ws.next("puzzle_current");
  return { puzzleId, code, sarah: ws };
}

describe("puzzle_answer", () => {
  it("tells the player at once that a correct answer is correct", async () => {
    const { puzzleId, sarah } = await soloRoom();

    sarah.send({ type: "puzzle_answer", puzzleId, answer: "ירושלים" });

    expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
  });

  it("tells the player at once that a wrong answer is wrong", async () => {
    const { puzzleId, sarah } = await soloRoom();

    sarah.send({ type: "puzzle_answer", puzzleId, answer: "חברון" });

    expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: false });
  });

  it("shows a wrong answer only to the player who sent it, in all of their tabs", async () => {
    const { puzzleId, code, sarah } = await soloRoom();
    const sarahSecondTab = (await enterRoom(server, code, "browser-sarah")).ws;
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await rivka.next("puzzle_current");

    sarah.send({ type: "puzzle_answer", puzzleId, answer: "חברון" });

    expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: false });
    expect(await sarahSecondTab.next("puzzle_answer_result")).toMatchObject({ correct: false });
    // Rivka got nothing: her first answer result is the one for her own (correct) answer.
    rivka.send({ type: "puzzle_answer", puzzleId, answer: "ירושלים" });
    expect(await rivka.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
  });

  it("refuses an answer to a puzzle the room is not on, and shows the player the current one", async () => {
    const { puzzleId, sarah } = await soloRoom();
    const otherPuzzle = await seedPuzzle(server, { zone: 5, order: 1, acceptedAnswers: ["מגדל דוד"] });

    sarah.send({ type: "puzzle_answer", puzzleId: otherPuzzle, answer: "מגדל דוד" });

    expect(await sarah.next("error")).toEqual({ type: "error", code: "puzzle_not_current", requestType: "puzzle_answer" });
    expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: puzzleId, title: "חידת בדיקה" } });
  });

  it("refuses an answer when the room has no puzzle loaded", async () => {
    const draft = await seedPuzzle(server, { status: "draft", acceptedAnswers: ["ירושלים"] });
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const { ws } = await enterRoom(server, code, "browser-sarah");
    await ws.next("puzzle_current");

    ws.send({ type: "puzzle_answer", puzzleId: draft, answer: "ירושלים" });

    expect(await ws.next("error")).toEqual({ type: "error", code: "puzzle_not_current", requestType: "puzzle_answer" });
  });

  it("moves a player whose puzzle was unapproved mid-game on to the puzzle now in its place", async () => {
    const { puzzleId, sarah } = await soloRoom();
    const next = await seedPuzzle(server, { order: 2, title: "החידה הבאה", acceptedAnswers: ["חברון"] });
    // Fixture: the admin screen (a later issue) sends an edited puzzle back to draft.
    await server.db.query("UPDATE puzzles SET status = 'draft' WHERE id = $1", [puzzleId]);

    sarah.send({ type: "puzzle_answer", puzzleId, answer: "ירושלים" });

    expect(await sarah.next("error")).toEqual({ type: "error", code: "puzzle_not_current", requestType: "puzzle_answer" });
    expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: next, title: "החידה הבאה" } });
  });

  it("refuses an answer from a connection that has not joined a room", async () => {
    const puzzleId = await seedPuzzle(server);
    const ws = await server.connectWs();

    ws.send({ type: "puzzle_answer", puzzleId, answer: "ירושלים" });

    expect(await ws.next("error")).toEqual({ type: "error", code: "not_in_room", requestType: "puzzle_answer" });
  });

  it("refuses malformed answers", async () => {
    const { puzzleId, sarah } = await soloRoom();

    for (const frame of [
      { type: "puzzle_answer", puzzleId, answer: 42 },
      { type: "puzzle_answer", puzzleId },
      { type: "puzzle_answer", puzzleId, answer: "   " },
      { type: "puzzle_answer", puzzleId, answer: "א".repeat(201) },
      { type: "puzzle_answer", answer: "ירושלים" },
      { type: "puzzle_answer", puzzleId: "not-a-uuid", answer: "ירושלים" },
    ]) {
      sarah.send(frame);
      expect(await sarah.next("error")).toEqual({ type: "error", code: "bad_request", requestType: "puzzle_answer" });
    }
  });

  it("accepts any of the puzzle's accepted answers", async () => {
    const accepted = ["ים המלח", "ים המוות", "ימה של סדום"];
    const ids: string[] = [];
    for (let order = 1; order <= 3; order++) ids.push(await seedPuzzle(server, { order, acceptedAnswers: accepted }));
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const { ws } = await enterRoom(server, code, "browser-sarah");

    // A correct answer moves the room on, so each accepted answer solves the next of three such puzzles.
    for (const [i, answer] of accepted.entries()) {
      ws.send({ type: "puzzle_answer", puzzleId: ids[i], answer });
      expect(await ws.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId: ids[i], correct: true });
    }
  });
});
