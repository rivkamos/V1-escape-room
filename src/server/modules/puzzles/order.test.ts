import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

const HOUR = 60 * 60_000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** The correct (chronological) order. */
const CHRONOLOGICAL = ["חורבן בית ראשון", "גלות בבל", "שיבת ציון", "חורבן בית שני"];

function seedOrder(acceptedAnswers: unknown = CHRONOLOGICAL) {
  return seedPuzzle(server, {
    type: "order",
    title: "ציר הזמן",
    prompt: "סדרו את האירועים מהמוקדם למאוחר.",
    acceptedAnswers,
  });
}

async function enter(nickname: string, browserId: string) {
  const { code } = await openRoom(server, nickname, browserId);
  const { ws } = await enterRoom(server, code, browserId);
  return { code, ws, frame: await ws.next("puzzle_current") };
}

async function soloRoom() {
  const puzzleId = await seedOrder();
  const { code, ws, frame } = await enter("שרה", "browser-sarah");
  return { puzzleId, code, sarah: ws, frame };
}

describe("order puzzle", () => {
  it("shows the question and every item to order", async () => {
    const { puzzleId, frame } = await soloRoom();

    expect(frame).toEqual({
      type: "puzzle_current",
      puzzle: {
        id: puzzleId,
        zone: 1,
        order: 1,
        type: "order",
        title: "ציר הזמן",
        prompt: "סדרו את האירועים מהמוקדם למאוחר.",
        items: expect.any(Array),
      },
    });
    const items = (frame.puzzle as { items: string[] }).items;
    expect([...items].sort()).toEqual([...CHRONOLOGICAL].sort());
  });

  it("does not show the items in the correct order", async () => {
    const puzzleId = await seedOrder(["1", "2", "3", "4", "5"]);
    const { frame } = await enter("שרה", "browser-sarah");

    expect(frame).toMatchObject({ puzzle: { id: puzzleId } });
    expect((frame.puzzle as { items: string[] }).items).not.toEqual(["1", "2", "3", "4", "5"]);
  });

  it("does not reveal the correct order: the view is the same whatever the correct order is", async () => {
    const { puzzleId, frame } = await soloRoom();
    // Fixture: the same puzzle with another correct order (as the admin screen would edit it).
    await server.db.query("UPDATE puzzles SET accepted_answers = $2 WHERE id = $1", [
      puzzleId,
      JSON.stringify([...CHRONOLOGICAL].reverse()),
    ]);

    const rivka = await enter("רבקה", "browser-rivka");

    expect(rivka.frame).toEqual(frame);
  });

  it("checks the order on the server: the correct order is correct", async () => {
    const { puzzleId, sarah } = await soloRoom();

    sarah.send({ type: "puzzle_answer", puzzleId, answer: CHRONOLOGICAL });

    expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
  });

  it("tells only the player who sent a wrong order that it is wrong", async () => {
    const { puzzleId, code, sarah } = await soloRoom();
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await rivka.next("puzzle_current");

    sarah.send({
      type: "puzzle_answer",
      puzzleId,
      answer: ["גלות בבל", "חורבן בית ראשון", "שיבת ציון", "חורבן בית שני"],
    });

    expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: false });
    rivka.send({ type: "puzzle_answer", puzzleId, answer: CHRONOLOGICAL });
    expect(await rivka.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
  });

  it("refuses an answer that is not a complete ordering of the items", async () => {
    const { puzzleId, sarah } = await soloRoom();

    for (const answer of [
      "חורבן בית ראשון",
      CHRONOLOGICAL.slice(0, 3),
      [...CHRONOLOGICAL, "גלות בבל"],
      ["חורבן בית ראשון", "גלות בבל", "שיבת ציון", "גלות בבל"],
      ["חורבן בית ראשון", "גלות בבל", "שיבת ציון", "מרד בר כוכבא"],
      [1, 2, 3, 4],
      [],
      null,
    ]) {
      sarah.send({ type: "puzzle_answer", puzzleId, answer });
      expect(await sarah.next("error")).toEqual({ type: "error", code: "bad_request", requestType: "puzzle_answer" });
    }
  });

  it("counts an ordering as room activity: checking at 23 hours keeps the room open 23 hours later", async () => {
    const { puzzleId, code, sarah } = await soloRoom();

    await server.clock.advance(23 * HOUR);
    sarah.send({ type: "puzzle_answer", puzzleId, answer: [...CHRONOLOGICAL].reverse() });
    await sarah.next("puzzle_answer_result");
    await server.clock.advance(23 * HOUR);

    const res = await server.request(`/api/rooms/${code}/join`, {
      method: "POST",
      body: { nickname: "רבקה", browserId: "browser-rivka" },
    });
    expect(res.status).toBe(200);
  });
});
