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

it("sends a hint's text only once the hint is open, and never the hints of other puzzles", async () => {
  const puzzleId = await seedPuzzle(server, { order: 1, hints: ["רמז-קטן-פתוח", "רמז-גדול-סגור", "פתרון-מלא-סגור"] });
  await seedPuzzle(server, { order: 2, hints: ["רמז-קטן-של-הבאה", "רמז-גדול-של-הבאה", "פתרון-של-הבאה"] });
  const received: unknown[] = [];
  const http = async (path: string, body?: unknown) => {
    const res = await server.request(path, body === undefined ? {} : { method: "POST", body });
    const json = await res.json();
    received.push(json);
    return json;
  };
  const { room } = await http("/api/rooms", { nickname: "שרה", browserId: "browser-sarah" });
  await http(`/api/rooms/${room.code}/join`, { nickname: "רבקה", browserId: "browser-rivka" });
  const sarah = recording(await server.connectWs(), received);
  const rivka = recording(await server.connectWs(), received);
  sarah.send({ type: "room_join", code: room.code, browserId: "browser-sarah" });
  rivka.send({ type: "room_join", code: room.code, browserId: "browser-rivka" });
  await sarah.next("hint_list");
  await rivka.next("hint_list");
  // Asking for a later level before the earlier one is open reveals nothing.
  rivka.send({ type: "hint_request", puzzleId, level: 3 });
  rivka.send({ type: "hint_request", puzzleId, level: 2 });
  await drain(sarah);
  await drain(rivka);
  expect(JSON.stringify(received)).not.toContain("רמז-");

  sarah.send({ type: "hint_request", puzzleId, level: 1 });
  expect(await rivka.next("hint_opened")).toMatchObject({ hint: { level: 1, text: "רמז-קטן-פתוח" } });
  rivka.send({ type: "hint_request", puzzleId, level: 1 });
  sarah.send({ type: "room_join", code: room.code, browserId: "browser-sarah" });
  await drain(sarah);
  await drain(rivka);

  const everything = JSON.stringify(received);
  expect(everything).toContain("רמז-קטן-פתוח");
  for (const secret of ["רמז-גדול-סגור", "פתרון-מלא-סגור", "של-הבאה"]) {
    expect(everything).not.toContain(secret);
  }
});
