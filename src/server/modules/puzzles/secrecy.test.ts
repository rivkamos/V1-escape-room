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

/** Every frame the socket receives until (and including) the next `error`, which the caller provokes. */
async function drain(ws: TestSocket): Promise<Record<string, unknown>[]> {
  ws.send({ type: "no_such_type" });
  const frames: Record<string, unknown>[] = [];
  for (;;) {
    const frame = await ws.next();
    frames.push(frame);
    if (frame.type === "error" && frame.requestType === "no_such_type") return frames;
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
  const sarah = await server.connectWs();
  const rivka = await server.connectWs();
  sarah.send({ type: "room_join", code: room.code, browserId: "browser-sarah" });
  rivka.send({ type: "room_join", code: room.code, browserId: "browser-rivka" });
  expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: puzzleId } });
  await rivka.next("puzzle_current");

  sarah.send({ type: "puzzle_answer", puzzleId, answer: "לא נכון" });
  expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: false });
  rivka.send({ type: "puzzle_answer", puzzleId, answer: SECRETS.answers[1] });
  expect(await rivka.next("puzzle_answer_result")).toMatchObject({ correct: true });
  // Rejoining sends the full state again.
  sarah.send({ type: "room_join", code: room.code, browserId: "browser-sarah" });
  received.push(...(await drain(sarah)), ...(await drain(rivka)));

  // Not even the answer Rivka typed herself is echoed back.
  const everything = JSON.stringify(received);
  for (const secret of [...SECRETS.answers, ...SECRETS.hints, SECRETS.explanation, SECRETS.sources, "טיוטה-סודית"]) {
    expect(everything).not.toContain(secret);
  }
});
