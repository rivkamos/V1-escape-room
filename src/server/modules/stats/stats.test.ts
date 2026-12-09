import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

const SECOND = 1000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

let roomCount = 0;

/** A fresh room with one player online, its join frames read. */
async function newRoom(): Promise<TestSocket> {
  roomCount++;
  const { code } = await openRoom(server, `שחקן${roomCount}`, `browser-${roomCount}`);
  const { ws } = await enterRoom(server, code, `browser-${roomCount}`);
  await settle(ws);
  return ws;
}

async function solve(ws: TestSocket, puzzleId: string, answer: string): Promise<void> {
  ws.send({ type: "puzzle_answer", puzzleId, answer });
  expect(await ws.next("puzzle_answer_result")).toMatchObject({ puzzleId, correct: true });
  await settle(ws);
}

/** A room that solves `puzzleId` (its first puzzle) `seconds` after it opened. */
async function roomSolvesAfter(puzzleId: string, seconds: number): Promise<void> {
  const ws = await newRoom();
  await server.clock.advance(seconds * SECOND);
  await solve(ws, puzzleId, "ירושלים");
  await ws.close();
}

async function adminToken(): Promise<string> {
  const res = await server.request("/api/admin/login", { method: "POST", body: { password: "test-admin-password" } });
  expect(res.status).toBe(200);
  return (await res.json()).token;
}

async function stats(): Promise<{ minSamples: number; puzzles: Record<string, unknown>[] }> {
  const res = await server.request("/api/admin/stats", { headers: { authorization: `Bearer ${await adminToken()}` } });
  expect(res.status).toBe(200);
  return res.json();
}

describe("GET /api/admin/stats", () => {
  it("is for the admin only", async () => {
    expect((await server.request("/api/admin/stats")).status).toBe(401);
    const res = await server.request("/api/admin/stats", { headers: { authorization: "Bearer 123.forged" } });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "admin_unauthorized" } });
  });

  it("uses the admin's estimate until a puzzle has samples", async () => {
    const id = await seedPuzzle(server, { title: "שבעת המינים", estimatedSeconds: 300 });

    const body = await stats();
    // Numbers only: never accepted answers or hint texts.
    expect(JSON.stringify(body)).not.toMatch(/ירושלים|רמז קטן|רמז גדול|פתרון מלא/);
    expect(body).toEqual({
      minSamples: 20,
      puzzles: [
        {
          puzzleId: id,
          title: "שבעת המינים",
          zone: 1,
          order: 1,
          status: "approved",
          estimatedSeconds: 300,
          samples: 0,
          measuredSeconds: null,
          averageSeconds: 300,
          averageSource: "estimate",
          autoHintAfterSeconds: 150,
          hintRates: null,
        },
      ],
    });
  });

  it("switches to the measured average once 20 rooms solved the puzzle", async () => {
    const id = await seedPuzzle(server, { estimatedSeconds: 300 });
    for (let i = 0; i < 19; i++) await roomSolvesAfter(id, 240);

    expect((await stats()).puzzles[0]).toMatchObject({
      samples: 19,
      measuredSeconds: 240,
      averageSeconds: 300,
      averageSource: "estimate",
      autoHintAfterSeconds: 150,
    });

    await roomSolvesAfter(id, 440);

    expect((await stats()).puzzles[0]).toMatchObject({
      samples: 20,
      measuredSeconds: 250,
      averageSeconds: 250,
      averageSource: "measured",
      autoHintAfterSeconds: 125,
    });
  });

  it("counts a puzzle left open for hours as the 45-minute game at most", async () => {
    const id = await seedPuzzle(server);
    await roomSolvesAfter(id, 20 * 3600);

    expect((await stats()).puzzles[0]).toMatchObject({ samples: 1, measuredSeconds: 2700 });
  });

  it("times each puzzle from the room's previous solve", async () => {
    const first = await seedPuzzle(server, { order: 1, acceptedAnswers: ["ירושלים"] });
    const second = await seedPuzzle(server, { order: 2, acceptedAnswers: ["בבל"] });
    const ws = await newRoom();
    await server.clock.advance(100 * SECOND);
    await solve(ws, first, "ירושלים");
    await server.clock.advance(250 * SECOND);
    await solve(ws, second, "בבל");

    const [one, two] = (await stats()).puzzles;
    expect(one).toMatchObject({ puzzleId: first, samples: 1, measuredSeconds: 100 });
    expect(two).toMatchObject({ puzzleId: second, samples: 1, measuredSeconds: 250 });
  });

  it("gives the share of solving rooms that opened each hint level", async () => {
    const id = await seedPuzzle(server);
    for (const levels of [0, 1, 2, 3]) {
      const ws = await newRoom();
      for (let level = 1; level <= levels; level++) {
        ws.send({ type: "hint_request", puzzleId: id, level });
        await ws.next("hint_opened");
      }
      await server.clock.advance(60 * SECOND);
      await solve(ws, id, "ירושלים");
      await ws.close();
    }

    expect((await stats()).puzzles[0]).toMatchObject({
      samples: 4,
      hintRates: { small: 0.75, big: 0.5, solution: 0.25, auto: 0 },
    });
  });
});
