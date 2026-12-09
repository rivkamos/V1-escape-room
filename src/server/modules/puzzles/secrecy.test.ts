import { afterEach, beforeEach, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** Server-only puzzle text. Each is distinctive, so finding it anywhere in a response is a leak. */
const SECRETS = {
  answers: ["תשובה-סודית-אלפא", "תשובה-סודית-בטא"],
  hints: ["רמז-סודי-קטן", "רמז-סודי-גדול", "פתרון-סודי-מלא"] as [string, string, string],
  explanation: "הסבר-סודי-אחרי-פתרון",
  sources: "מקור-סודי",
};

/** Wraps a socket so that every frame it hands out is also kept in `log`. */
function recording(ws: TestSocket, log: unknown[]): TestSocket {
  return {
    ...ws,
    async next<T>(type?: string, timeoutMs?: number) {
      const frame = await ws.next<T>(type, timeoutMs);
      log.push(frame);
      return frame;
    },
  };
}

/** Takes every frame still waiting on the socket: provokes an `error` and reads up to it. */
async function drain(ws: TestSocket): Promise<void> {
  ws.send({ type: "no_such_type" });
  for (;;) {
    const frame = await ws.next();
    if (frame.type === "error" && frame.requestType === "no_such_type") return;
  }
}

it("never sends a correct answer or hints to players, and an explanation only once the room solved its puzzle", async () => {
  const puzzleId = await seedPuzzle(server, {
    order: 1,
    acceptedAnswers: SECRETS.answers,
    hints: SECRETS.hints,
    explanation: SECRETS.explanation,
    sources: SECRETS.sources,
  });
  const nextPuzzle = await seedPuzzle(server, {
    order: 2,
    acceptedAnswers: ["תשובה-סודית-גמא"],
    hints: ["רמז-סודי-קטן-2", "רמז-סודי-גדול-2", "פתרון-סודי-מלא-2"],
    explanation: "הסבר-סודי-של-החידה-הבאה",
    sources: "מקור-סודי-של-החידה-הבאה",
  });
  // A draft puzzle whose secrets must not leak either.
  await seedPuzzle(server, { zone: 1, order: 0, status: "draft", acceptedAnswers: ["טיוטה-סודית"], explanation: "הסבר-טיוטה" });
  const received: unknown[] = [];
  const http = async (path: string, body?: unknown) => {
    const res = await server.request(path, body === undefined ? {} : { method: "POST", body });
    const json = await res.json();
    received.push(json);
    return json;
  };

  const { room } = await http("/api/rooms", { nickname: "שרה", browserId: "browser-sarah" });
  await http(`/api/rooms/${room.code}/join`, { nickname: "רבקה", browserId: "browser-rivka" });
  await http(`/api/rooms/${room.code}?browserId=browser-rivka`);
  const sarah = recording(await server.connectWs(), received);
  const rivka = recording(await server.connectWs(), received);
  sarah.send({ type: "room_join", code: room.code, browserId: "browser-sarah" });
  rivka.send({ type: "room_join", code: room.code, browserId: "browser-rivka" });
  expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: puzzleId } });
  expect(await rivka.next("puzzle_current")).toMatchObject({ puzzle: { id: puzzleId } });
  sarah.send({ type: "puzzle_answer", puzzleId, answer: "לא נכון" });
  expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: false });
  await drain(sarah);
  await drain(rivka);

  // Before the room solves the puzzle, not even its explanation and sources have been sent.
  const beforeSolving = JSON.stringify(received);
  expect(beforeSolving).toContain(puzzleId);
  expect(beforeSolving).not.toContain(SECRETS.explanation);
  expect(beforeSolving).not.toContain(SECRETS.sources);

  rivka.send({ type: "puzzle_answer", puzzleId, answer: SECRETS.answers[1] });
  expect(await rivka.next("puzzle_answer_result")).toMatchObject({ correct: true });
  expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: nextPuzzle } });
  // Rejoining sends the full state again.
  sarah.send({ type: "room_join", code: room.code, browserId: "browser-sarah" });
  await drain(sarah);
  await drain(rivka);

  // Every HTTP body and every WebSocket frame either player got. Not even the answer Rivka typed is echoed.
  const everything = JSON.stringify(received);
  expect(everything).toContain(SECRETS.explanation);
  expect(everything).toContain(SECRETS.sources);
  for (const secret of [
    ...SECRETS.answers,
    ...SECRETS.hints,
    "תשובה-סודית-גמא",
    "רמז-סודי",
    "הסבר-סודי-של-החידה-הבאה",
    "מקור-סודי-של-החידה-הבאה",
    "טיוטה-סודית",
    "הסבר-טיוטה",
  ]) {
    expect(everything).not.toContain(secret);
  }
});
