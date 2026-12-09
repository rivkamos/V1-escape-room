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

const OPTIONS = ["אשר", "זבולון", "גד", "נפתלי"];

/** A choice puzzle ("which tribe settled east of the Jordan?") whose correct option is "גד". */
function seedChoice(acceptedAnswers: unknown = ["גד"]) {
  return seedPuzzle(server, {
    type: "choice",
    title: "נחלות השבטים",
    prompt: "איזה שבט התיישב בעבר הירדן המזרחי?",
    content: { options: OPTIONS },
    acceptedAnswers,
  });
}

async function soloRoom() {
  const puzzleId = await seedChoice();
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");
  const frame = await ws.next("puzzle_current");
  return { puzzleId, code, sarah: ws, frame };
}

describe("choice puzzle", () => {
  it("shows the question and the options in the author's order, without marking any of them", async () => {
    const { puzzleId, frame } = await soloRoom();

    expect(frame).toEqual({
      type: "puzzle_current",
      puzzle: {
        id: puzzleId,
        zone: 1,
        order: 1,
        type: "choice",
        title: "נחלות השבטים",
        prompt: "איזה שבט התיישב בעבר הירדן המזרחי?",
        options: ["אשר", "זבולון", "גד", "נפתלי"],
      },
    });
  });

  it("does not reveal which option is correct: the view is the same whichever option is", async () => {
    const { puzzleId, frame } = await soloRoom();
    // Fixture: the same puzzle with another correct option (as the admin screen would edit it).
    await server.db.query(`UPDATE puzzles SET accepted_answers = '["נפתלי"]' WHERE id = $1`, [puzzleId]);

    const { code } = await openRoom(server, "רבקה", "browser-rivka");
    const { ws } = await enterRoom(server, code, "browser-rivka");

    expect(await ws.next("puzzle_current")).toEqual(frame);
  });

  it("tells the player the chosen option is correct", async () => {
    const { puzzleId, sarah } = await soloRoom();

    sarah.send({ type: "puzzle_answer", puzzleId, answer: "גד" });

    expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
  });

  it("tells only the player who chose a wrong option that it is wrong", async () => {
    const { puzzleId, code, sarah } = await soloRoom();
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await rivka.next("puzzle_current");

    sarah.send({ type: "puzzle_answer", puzzleId, answer: "אשר" });

    expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: false });
    rivka.send({ type: "puzzle_answer", puzzleId, answer: "גד" });
    expect(await rivka.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
  });

  it("accepts every option the author marked correct", async () => {
    const puzzleId = await seedChoice(["גד", "נפתלי"]);

    // A correct answer moves the room on (issue #5), so each option is tried in a fresh room.
    for (const [i, [answer, correct]] of ([
      ["גד", true],
      ["נפתלי", true],
      ["זבולון", false],
    ] as const).entries()) {
      const { code } = await openRoom(server, "שרה", `browser-${i}`);
      const { ws } = await enterRoom(server, code, `browser-${i}`);
      ws.send({ type: "puzzle_answer", puzzleId, answer });
      expect(await ws.next("puzzle_answer_result")).toMatchObject({ correct });
    }
  });

  it("ignores spaces around the correct option in the puzzle data", async () => {
    const puzzleId = await seedChoice([" גד "]);
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const { ws } = await enterRoom(server, code, "browser-sarah");

    ws.send({ type: "puzzle_answer", puzzleId, answer: "גד" });

    expect(await ws.next("puzzle_answer_result")).toMatchObject({ correct: true });
  });

  it("refuses an answer that is not one of the options", async () => {
    const { puzzleId, sarah } = await soloRoom();

    for (const answer of ["ראובן", "", 2, ["גד"], null, { option: "גד" }]) {
      sarah.send({ type: "puzzle_answer", puzzleId, answer });
      expect(await sarah.next("error")).toEqual({ type: "error", code: "bad_request", requestType: "puzzle_answer" });
    }
  });

  it("counts a choice as room activity: choosing at 23 hours keeps the room open 23 hours later", async () => {
    const { puzzleId, code, sarah } = await soloRoom();

    await server.clock.advance(23 * HOUR);
    sarah.send({ type: "puzzle_answer", puzzleId, answer: "אשר" });
    await sarah.next("puzzle_answer_result");
    await server.clock.advance(23 * HOUR);

    const res = await server.request(`/api/rooms/${code}/join`, {
      method: "POST",
      body: { nickname: "רבקה", browserId: "browser-rivka" },
    });
    expect(res.status).toBe(200);
  });
});
