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

it("never sends a correct answer (or hints, explanation, sources) to players, over HTTP or WebSocket", async () => {
  const puzzleId = await seedPuzzle(server, {
    acceptedAnswers: SECRETS.answers,
    hints: SECRETS.hints,
    explanation: SECRETS.explanation,
    sources: SECRETS.sources,
  });
  // A draft puzzle whose secrets must not leak either.
  await seedPuzzle(server, { zone: 1, order: 0, status: "draft", acceptedAnswers: ["טיוטה-סודית"] });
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
  rivka.send({ type: "puzzle_answer", puzzleId, answer: SECRETS.answers[1] });
  expect(await rivka.next("puzzle_answer_result")).toMatchObject({ correct: true });
  // Rejoining sends the full state again.
  sarah.send({ type: "room_join", code: room.code, browserId: "browser-sarah" });
  await drain(sarah);
  await drain(rivka);

  // Every HTTP body and every WebSocket frame either player got. Not even the answer Rivka typed is echoed.
  const everything = JSON.stringify(received);
  expect(everything).toContain(puzzleId);
  for (const secret of [...SECRETS.answers, ...SECRETS.hints, SECRETS.explanation, SECRETS.sources, "טיוטה-סודית"]) {
    expect(everything).not.toContain(secret);
  }
});
