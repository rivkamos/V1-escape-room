import { afterEach, beforeEach, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

/** The safe puzzle (`interactive`): a code of digits entered on a keypad, checked on the server. */

const HOUR = 60 * 60_000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

async function safeRoom(fixture: { acceptedAnswers?: unknown } = {}) {
  const puzzleId = await seedPuzzle(server, {
    type: "interactive",
    title: "הכספת של הגניזה",
    prompt: "מספר הספרים בתורה, ואחריו מספר השבטים",
    acceptedAnswers: fixture.acceptedAnswers ?? ["0512"],
  });
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");
  const current = await ws.next("puzzle_current");
  return { puzzleId, code, sarah: ws, current };
}

it("shows the safe with the length of its code and never the code", async () => {
  const { puzzleId, current } = await safeRoom();

  expect(current).toEqual({
    type: "puzzle_current",
    puzzle: {
      id: puzzleId,
      zone: 1,
      order: 1,
      type: "interactive",
      title: "הכספת של הגניזה",
      prompt: "מספר הספרים בתורה, ואחריו מספר השבטים",
      codeLength: 4,
    },
  });
});

it("has as many places as its code has digits", async () => {
  const { current } = await safeRoom({ acceptedAnswers: ["123456"] });

  expect(current).toMatchObject({ puzzle: { type: "interactive", codeLength: 6 } });
});

it("reads a code saved as a whole number as its digits", async () => {
  const { puzzleId, current, sarah } = await safeRoom({ acceptedAnswers: [1234] });
  expect(current).toMatchObject({ puzzle: { codeLength: 4 } });

  sarah.send({ type: "puzzle_answer", puzzleId, answer: "1234" });

  expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: true });
});

it("opens the safe for the right code, including its leading zero", async () => {
  const { puzzleId, sarah } = await safeRoom();

  sarah.send({ type: "puzzle_answer", puzzleId, answer: "0512" });

  expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
});

it("keeps the safe shut for a wrong code, and tells only the player who tried it", async () => {
  const { puzzleId, code, sarah } = await safeRoom();
  await joinOverHttp(server, code, "רבקה", "browser-rivka");
  const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
  await settle(rivka);

  sarah.send({ type: "puzzle_answer", puzzleId, answer: "5120" });

  expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: false });
  // Rivka got nothing about Sarah's try: her next result is for her own code.
  rivka.send({ type: "puzzle_answer", puzzleId, answer: "0512" });
  expect(await rivka.next()).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
});

it("accepts any of the safe's accepted codes", async () => {
  const { puzzleId, sarah } = await safeRoom({ acceptedAnswers: ["0512", "1205"] });
  // A correct code moves the room on (issue #5), so the second code is tried in a second room.
  const other = await openRoom(server, "משה", "browser-moshe");
  const moshe = (await enterRoom(server, other.code, "browser-moshe")).ws;

  for (const [ws, answer] of [
    [sarah, "0512"],
    [moshe, "1205"],
  ] as const) {
    ws.send({ type: "puzzle_answer", puzzleId, answer });
    expect(await ws.next("puzzle_answer_result")).toMatchObject({ correct: true });
  }
});

it("refuses a code that is not exactly as many digits as the safe has", async () => {
  const { puzzleId, sarah } = await safeRoom();

  for (const answer of ["051", "05120", "", "05a2", "٠٥١٢", " 0512", 512, ["0", "5", "1", "2"], null]) {
    sarah.send({ type: "puzzle_answer", puzzleId, answer });
    expect(await sarah.next("error")).toEqual({ type: "error", code: "bad_request", requestType: "puzzle_answer" });
  }
});

it("counts trying a code as room activity: a try at 23 hours keeps the room open 23 hours later", async () => {
  const { puzzleId, code, sarah } = await safeRoom();

  await server.clock.advance(23 * HOUR);
  sarah.send({ type: "puzzle_answer", puzzleId, answer: "9999" });
  await sarah.next("puzzle_answer_result");
  await server.clock.advance(23 * HOUR);

  const res = await server.request(`/api/rooms/${code}/join`, {
    method: "POST",
    body: { nickname: "רבקה", browserId: "browser-rivka" },
  });
  expect(res.status).toBe(200);
});

it("never sends the safe's code to players, over HTTP or WebSocket", async () => {
  const secret = "90817263";
  const puzzleId = await seedPuzzle(server, { type: "interactive", acceptedAnswers: [secret] });
  const received: unknown[] = [];
  const res = await server.request("/api/rooms", { method: "POST", body: { nickname: "שרה", browserId: "browser-sarah" } });
  const body = await res.json();
  received.push(body);
  const ws = await server.connectWs();
  ws.send({ type: "room_join", code: body.room.code, browserId: "browser-sarah" });
  received.push(await ws.next("room_state"), await ws.next("puzzle_current"));

  ws.send({ type: "puzzle_answer", puzzleId, answer: "12345678" });
  received.push(await ws.next("puzzle_answer_result"));
  // Rejoining sends the full state again.
  ws.send({ type: "room_join", code: body.room.code, browserId: "browser-sarah" });
  received.push(await ws.next("room_state"), await ws.next("puzzle_current"));

  const everything = JSON.stringify(received);
  expect(everything).toContain(puzzleId);
  expect(everything).not.toContain(secret);
});
