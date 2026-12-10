import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

/**
 * Issue #13, the fixed route (user stories 23, 26): 5 zones in order, then the exit puzzle, which is
 * always last and whose solve closes the game. One approved exit puzzle at most. Fewer approved
 * puzzles never block a game.
 */

let server: TestServer;
let token: string;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
  const res = await server.request("/api/admin/login", { method: "POST", body: { password: "test-admin-password" } });
  token = ((await res.json()) as { token: string }).token;
});
afterEach(async () => {
  await server.close();
});

function admin(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  return server.request(path, { ...init, headers: { authorization: `Bearer ${token}` } });
}

type View = Record<string, unknown>;

async function sarahsRoom(): Promise<{ code: string; sarah: TestSocket; first: View | null }> {
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws: sarah } = await enterRoom(server, code, "browser-sarah");
  const first = (await sarah.next<{ puzzle: View | null }>("puzzle_current")).puzzle;
  sarah.send({ type: "room_start" });
  await sarah.next("room_updated");
  await settle(sarah);
  return { code, sarah, first };
}

/** Solves `puzzleId` from `ws`; returns the next current puzzle the room was pushed. */
async function solve(ws: TestSocket, puzzleId: string, answer: string): Promise<View | null> {
  ws.send({ type: "puzzle_answer", puzzleId, answer });
  expect(await ws.next("puzzle_answer_result")).toMatchObject({ correct: true });
  return (await ws.next<{ puzzle: View | null }>("puzzle_current")).puzzle;
}

describe("the route", () => {
  it("goes through the zones in order and ends with the exit puzzle, whatever the exit puzzle's zone", async () => {
    const exit = await seedPuzzle(server, { zone: 1, order: 0, title: "השער הגדול", acceptedAnswers: ["שער"], exit: true });
    const babylon = await seedPuzzle(server, { zone: 2, order: 1, title: "בבל", acceptedAnswers: ["בבל"] });
    const israel = await seedPuzzle(server, { zone: 1, order: 1, title: "שבעת המינים", acceptedAnswers: ["תמר"] });
    const jerusalem = await seedPuzzle(server, { zone: 5, order: 1, title: "ההר", acceptedAnswers: ["מוריה"] });
    const { sarah, first } = await sarahsRoom();

    expect(first).toMatchObject({ id: israel, zone: 1 });
    expect(await solve(sarah, israel, "תמר")).toMatchObject({ id: babylon, zone: 2 });
    expect(await solve(sarah, babylon, "בבל")).toMatchObject({ id: jerusalem, zone: 5 });
    expect(await solve(sarah, jerusalem, "מוריה")).toMatchObject({ id: exit, title: "השער הגדול", exit: true });
  });

  it("marks only the exit puzzle as the exit", async () => {
    await seedPuzzle(server, { zone: 1, order: 1, acceptedAnswers: ["תמר"] });
    await seedPuzzle(server, { zone: 5, order: 2, exit: true });
    const { first } = await sarahsRoom();

    expect(first).not.toHaveProperty("exit");
  });

  it("closes the game when the exit puzzle is solved", async () => {
    const israel = await seedPuzzle(server, { zone: 1, order: 1, acceptedAnswers: ["תמר"] });
    const exit = await seedPuzzle(server, { zone: 5, order: 2, acceptedAnswers: ["שער"], exit: true });
    const { sarah } = await sarahsRoom();
    await solve(sarah, israel, "תמר");

    expect(await solve(sarah, exit, "שער")).toBeNull();
    expect((await sarah.next("room_updated")).room).toMatchObject({ status: "finished" });
  });

  it("closes the game at the exit puzzle even when a puzzle is approved after the room reached it", async () => {
    const israel = await seedPuzzle(server, { zone: 1, order: 1, acceptedAnswers: ["תמר"] });
    const exit = await seedPuzzle(server, { zone: 5, order: 2, acceptedAnswers: ["שער"], exit: true });
    const { sarah } = await sarahsRoom();
    await solve(sarah, israel, "תמר");
    await seedPuzzle(server, { zone: 2, order: 1, acceptedAnswers: ["בבל"] });

    expect(await solve(sarah, exit, "שער")).toBeNull();
    expect((await sarah.next("room_updated")).room).toMatchObject({ status: "finished" });
  });

  it("does not block a game while fewer puzzles are approved: no exit puzzle, the last approved one finishes it", async () => {
    const israel = await seedPuzzle(server, { zone: 1, order: 1, acceptedAnswers: ["תמר"] });
    await seedPuzzle(server, { zone: 5, order: 2, exit: true, status: "draft" });
    const { sarah, first } = await sarahsRoom();

    expect(first).toMatchObject({ id: israel });
    expect(await solve(sarah, israel, "תמר")).toBeNull();
    expect((await sarah.next("room_updated")).room).toMatchObject({ status: "finished" });
  });
});

describe("one exit puzzle", () => {
  it("refuses to approve a second exit puzzle, and approves it once the first is rejected", async () => {
    const approved = await seedPuzzle(server, { zone: 5, order: 2, exit: true });
    const second = await seedPuzzle(server, { zone: 5, order: 3, exit: true, status: "draft" });

    const refused = await admin(`/api/admin/puzzles/${second}/approve`, { method: "POST" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: { code: "exit_puzzle_taken" } });
    const listed = (await (await admin("/api/admin/puzzles")).json()) as { puzzles: { id: string; status: string }[] };
    expect(listed.puzzles.find((p) => p.id === second)).toMatchObject({ status: "draft" });

    expect((await admin(`/api/admin/puzzles/${approved}/reject`, { method: "POST" })).status).toBe(200);
    const ok = await admin(`/api/admin/puzzles/${second}/approve`, { method: "POST" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ puzzle: { id: second, status: "approved", isExitPuzzle: true } });
  });

  it("still approves ordinary puzzles next to the exit puzzle", async () => {
    await seedPuzzle(server, { zone: 5, order: 2, exit: true });
    const ordinary = await seedPuzzle(server, { zone: 5, order: 1, status: "draft" });

    const res = await admin(`/api/admin/puzzles/${ordinary}/approve`, { method: "POST" });
    expect(res.status).toBe(200);
  });

  it("lists the exit puzzle last in the admin screen, like the game", async () => {
    const exit = await seedPuzzle(server, { zone: 3, order: 1, exit: true });
    const later = await seedPuzzle(server, { zone: 5, order: 1 });

    const listed = (await (await admin("/api/admin/puzzles")).json()) as { puzzles: { id: string }[] };
    expect(listed.puzzles.map((p) => p.id)).toEqual([later, exit]);
  });
});
