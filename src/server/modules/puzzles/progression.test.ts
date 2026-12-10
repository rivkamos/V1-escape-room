import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer, type TestSocket } from "../../../../test/support/test-server";

const HOUR = 60 * 60_000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** Three puzzles in zone 1, in order: the tribes (מנשה), the seven species (רימון), the Dead Sea (ים המלח). */
async function seedGame() {
  const tribes = await seedPuzzle(server, {
    order: 1,
    title: "שבטי ישראל",
    acceptedAnswers: ["מנשה"],
    explanation: "שבט מנשה קיבל נחלה משני עברי הירדן.",
    sources: "במדבר לב",
  });
  const species = await seedPuzzle(server, {
    order: 2,
    title: "שבעת המינים",
    acceptedAnswers: ["רימון"],
    explanation: "הרימון הוא אחד משבעת המינים.",
    sources: "דברים ח",
  });
  const deadSea = await seedPuzzle(server, {
    order: 3,
    title: "ים המלח",
    acceptedAnswers: ["ים המלח"],
    explanation: "ים המלח הוא המקום הנמוך ביותר על פני היבשה.",
    sources: "בראשית יד",
  });
  return { tribes, species, deadSea };
}

/** Sarah and Rivka, both connected, with their join frames read. */
async function twoPlayers() {
  const { code, playerId: sarahId } = await openRoom(server, "שרה", "browser-sarah");
  const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
  const rivkaId = await joinOverHttp(server, code, "רבקה", "browser-rivka");
  const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
  await settle(sarah);
  await settle(rivka);
  return { code, sarah, sarahId, rivka, rivkaId };
}

/** Joins (or rejoins) and returns the progress and current puzzle the player is shown. */
async function look(code: string, browserId: string) {
  const { ws } = await enterRoom(server, code, browserId);
  const progress = (await ws.next("puzzle_progress")).progress as Record<string, unknown>;
  const current = (await ws.next("puzzle_current")).puzzle as { id: string } | null;
  ws.close();
  return { progress, current };
}

describe("a correct answer", () => {
  it("moves the whole room to the next puzzle, credited to the solver, with the explanation", async () => {
    const { tribes, species } = await seedGame();
    const { sarah, sarahId, rivka } = await twoPlayers();
    await server.clock.advance(90_000);

    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });

    expect(await sarah.next()).toEqual({ type: "puzzle_answer_result", puzzleId: tribes, correct: true });
    const solve = {
      puzzleId: tribes,
      zone: 1,
      order: 1,
      title: "שבטי ישראל",
      solvedBy: { id: sarahId, nickname: "שרה" },
      solvedAt: "2026-03-01T10:01:30.000Z",
      explanation: "שבט מנשה קיבל נחלה משני עברי הירדן.",
      sources: "במדבר לב",
    };
    for (const ws of [sarah, rivka]) {
      // Nobody pressed start: this first solve started the clock, so the room view comes first.
      expect(await ws.next()).toMatchObject({ type: "room_updated", room: { clock: { startedAt: "2026-03-01T10:01:30.000Z" } } });
      expect(await ws.next()).toEqual({ type: "puzzle_solved", solve });
      expect(await ws.next()).toEqual({
        type: "puzzle_progress",
        progress: { solved: [solve], total: 3, finished: false },
      });
      expect(await ws.next()).toMatchObject({ type: "puzzle_current", puzzle: { id: species, title: "שבעת המינים" } });
    }
  });

  it("is shown to everyone in the room, in all their tabs, and to nobody in another room", async () => {
    const { tribes, species } = await seedGame();
    const { code, sarah, rivka } = await twoPlayers();
    const rivkaSecondTab = (await enterRoom(server, code, "browser-rivka")).ws;
    await settle(rivkaSecondTab);
    const other = await openRoom(server, "משה", "browser-moshe");
    const moshe = (await enterRoom(server, other.code, "browser-moshe")).ws;
    await settle(moshe);

    rivka.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });

    for (const ws of [sarah, rivka, rivkaSecondTab]) {
      expect(await ws.next("puzzle_solved")).toMatchObject({ solve: { solvedBy: { nickname: "רבקה" } } });
      expect(await ws.next("puzzle_current")).toMatchObject({ puzzle: { id: species } });
    }
    // Moshe's room is still on its first puzzle: his own correct answer is the next thing he hears about.
    moshe.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    expect(await moshe.next()).toEqual({ type: "puzzle_answer_result", puzzleId: tribes, correct: true });
  });

  it("is remembered: a player who joins later sees who solved what, and the room's current puzzle", async () => {
    const { tribes, species, deadSea } = await seedGame();
    const { code, sarah, sarahId, rivka, rivkaId } = await twoPlayers();
    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await rivka.next("puzzle_current");
    await server.clock.advance(5 * 60_000);
    rivka.send({ type: "puzzle_answer", puzzleId: species, answer: "רִמּוֹן" });
    await sarah.next("puzzle_current");
    await sarah.next("puzzle_current");

    await joinOverHttp(server, code, "לאה", "browser-leah");
    const { progress, current } = await look(code, "browser-leah");

    expect(progress).toEqual({
      solved: [
        {
          puzzleId: tribes,
          zone: 1,
          order: 1,
          title: "שבטי ישראל",
          solvedBy: { id: sarahId, nickname: "שרה" },
          solvedAt: "2026-03-01T10:00:00.000Z",
          explanation: "שבט מנשה קיבל נחלה משני עברי הירדן.",
          sources: "במדבר לב",
        },
        {
          puzzleId: species,
          zone: 1,
          order: 2,
          title: "שבעת המינים",
          solvedBy: { id: rivkaId, nickname: "רבקה" },
          solvedAt: "2026-03-01T10:05:00.000Z",
          explanation: "הרימון הוא אחד משבעת המינים.",
          sources: "דברים ח",
        },
      ],
      total: 3,
      finished: false,
    });
    expect(current).toMatchObject({ id: deadSea });
  });

  it("survives a server restart", async () => {
    const { tribes, species } = await seedGame();
    const { code, sarah } = await twoPlayers();
    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await sarah.next("puzzle_current");

    await server.close();
    server = await startTestServer({ clock: server.clock, keepData: true });
    const { progress, current } = await look(code, "browser-rivka");

    expect(progress).toMatchObject({ solved: [{ puzzleId: tribes, solvedBy: { nickname: "שרה" } }] });
    expect(current).toMatchObject({ id: species });
  });

  it("on the last puzzle finishes the game: no puzzle left, and the room is finished", async () => {
    const only = await seedPuzzle(server, { acceptedAnswers: ["ירושלים"], explanation: "ירושלים היא עיר הבירה." });
    const { sarah, rivka } = await twoPlayers();

    sarah.send({ type: "puzzle_answer", puzzleId: only, answer: "ירושלים" });

    for (const ws of [sarah, rivka]) {
      expect(await ws.next("puzzle_solved")).toMatchObject({ solve: { puzzleId: only, explanation: "ירושלים היא עיר הבירה." } });
      expect(await ws.next("puzzle_progress")).toMatchObject({ progress: { total: 1, finished: true } });
      expect(await ws.next("puzzle_current")).toEqual({ type: "puzzle_current", puzzle: null });
      expect(await ws.next("room_updated")).toMatchObject({ room: { status: "finished" } });
    }
  });
});

describe("a wrong answer", () => {
  it("does not move the room, and only the player who sent it hears about it", async () => {
    const { tribes } = await seedGame();
    const { code, sarah, rivka } = await twoPlayers();

    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "יהודה" });

    expect(await sarah.next()).toEqual({ type: "puzzle_answer_result", puzzleId: tribes, correct: false });
    // Rivka heard nothing: the next frame she gets is the result of her own answer.
    rivka.send({ type: "puzzle_answer", puzzleId: tribes, answer: "אפרים" });
    expect(await rivka.next()).toEqual({ type: "puzzle_answer_result", puzzleId: tribes, correct: false });
    const { progress, current } = await look(code, "browser-sarah");
    expect(progress).toEqual({ solved: [], total: 3, finished: false });
    expect(current).toMatchObject({ id: tribes });
  });
});

describe("answers that race", () => {
  it("advance the room once and credit exactly one solver when two players answer at the same time", async () => {
    const { tribes, species } = await seedGame();
    const { code, sarah, rivka } = await twoPlayers();

    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    rivka.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });

    const outcomes = await Promise.all([sarah, rivka].map((ws) => raceOutcome(ws, tribes)));
    expect(outcomes.sort()).toEqual(["already_solved", "solved"]);
    const { progress, current } = await look(code, "browser-sarah");
    expect((progress.solved as unknown[]).length).toBe(1);
    expect(current).toMatchObject({ id: species });
  });

  it("stay consistent with a full room of eight answering at once, many times over", async () => {
    const ids: string[] = [];
    for (let order = 1; order <= 5; order++) ids.push(await seedPuzzle(server, { order, acceptedAnswers: ["ירושלים"] }));
    const { code } = await openRoom(server, "שחקן1", "browser-1");
    for (let i = 2; i <= 8; i++) await joinOverHttp(server, code, `שחקן${i}`, `browser-${i}`);
    const sockets: TestSocket[] = [];
    for (let i = 1; i <= 8; i++) {
      const { ws } = await enterRoom(server, code, `browser-${i}`);
      sockets.push(ws);
    }
    for (const ws of sockets) await settle(ws);

    for (const puzzleId of ids.slice(0, 4)) {
      for (const ws of sockets) ws.send({ type: "puzzle_answer", puzzleId, answer: "ירושלים" });
      const outcomes = await Promise.all(sockets.map((ws) => raceOutcome(ws, puzzleId)));
      expect(outcomes.filter((o) => o === "solved")).toHaveLength(1);
    }

    const { progress, current } = await look(code, "browser-1");
    expect((progress.solved as { puzzleId: string }[]).map((s) => s.puzzleId)).toEqual(ids.slice(0, 4));
    expect(current).toMatchObject({ id: ids[4] });
  });
});

describe("an answer to a puzzle the room has already solved", () => {
  it("is not shown as wrong: the player hears it is solved and sees the current puzzle", async () => {
    const { tribes, species } = await seedGame();
    const { sarah, rivka } = await twoPlayers();
    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await rivka.next("puzzle_current");
    await settle(rivka);

    // Rivka's tab was behind: she answers the old puzzle, rightly and wrongly.
    for (const answer of ["מנשה", "יהודה"]) {
      rivka.send({ type: "puzzle_answer", puzzleId: tribes, answer });
      expect(await rivka.next()).toEqual({ type: "puzzle_already_solved", puzzleId: tribes });
      expect(await rivka.next()).toMatchObject({ type: "puzzle_current", puzzle: { id: species } });
    }
  });

  it("credits nothing to the late player", async () => {
    const { tribes } = await seedGame();
    const { code, sarah, rivka } = await twoPlayers();
    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await rivka.next("puzzle_current");

    rivka.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await rivka.next("puzzle_already_solved");

    const { progress } = await look(code, "browser-rivka");
    expect(progress).toEqual({
      solved: [expect.objectContaining({ puzzleId: tribes, solvedBy: expect.objectContaining({ nickname: "שרה" }) })],
      total: 3,
      finished: false,
    });
  });

  it("keeps the room alive: answering at 23 hours keeps it open 23 hours later", async () => {
    const { tribes } = await seedGame();
    const { code, sarah, rivka } = await twoPlayers();
    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await rivka.next("puzzle_current");

    await server.clock.advance(23 * HOUR);
    rivka.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await rivka.next("puzzle_already_solved");
    await server.clock.advance(23 * HOUR);

    const res = await server.request(`/api/rooms/${code}/join`, {
      method: "POST",
      body: { nickname: "לאה", browserId: "browser-leah" },
    });
    expect(res.status).toBe(200);
  });
});

describe("the room's current puzzle", () => {
  it("does not move when a puzzle that sorts before it is approved mid-game", async () => {
    const { tribes, species } = await seedGame();
    const { code, sarah } = await twoPlayers();
    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await sarah.next("puzzle_current");

    // Fixture: the admin screen approves a new puzzle at the very start of the game.
    await seedPuzzle(server, { order: 0, title: "חידה חדשה" });

    const { progress, current } = await look(code, "browser-sarah");
    expect(current).toMatchObject({ id: species });
    expect(progress).toMatchObject({ total: 4 });
  });

  it("does not move before the first solve either", async () => {
    const { tribes } = await seedGame();
    const { code } = await twoPlayers();

    await seedPuzzle(server, { order: 0, title: "חידה חדשה" });

    expect((await look(code, "browser-sarah")).current).toMatchObject({ id: tribes });
  });

  it("does not move when puzzles are reordered mid-game", async () => {
    const { tribes, species, deadSea } = await seedGame();
    const { code, sarah } = await twoPlayers();
    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    await sarah.next("puzzle_current");

    // Fixture: the admin screen moves the Dead Sea puzzle before the seven species.
    await server.db.query("UPDATE puzzles SET sort_order = 0 WHERE id = $1", [deadSea]);

    expect((await look(code, "browser-sarah")).current).toMatchObject({ id: species });
  });

  it("after a solve, is the first puzzle in game order the room has not solved", async () => {
    const { tribes, species, deadSea } = await seedGame();
    const { sarah } = await twoPlayers();
    // Fixture: the Dead Sea puzzle moves first, after the room is already on the tribes puzzle.
    await server.db.query("UPDATE puzzles SET sort_order = 0 WHERE id = $1", [deadSea]);

    sarah.send({ type: "puzzle_answer", puzzleId: tribes, answer: "מנשה" });
    expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: deadSea } });
    sarah.send({ type: "puzzle_answer", puzzleId: deadSea, answer: "ים המלח" });
    expect(await sarah.next("puzzle_current")).toMatchObject({ puzzle: { id: species } });
  });
});

/**
 * Reads one player's frames after everyone answered the current puzzle `puzzleId` at once, until it
 * has both its own outcome ("solved": its answer advanced the room; "already_solved": someone else
 * was first) and the room's `puzzle_solved`, which may come in either order. Then drops the rest.
 */
async function raceOutcome(ws: TestSocket, puzzleId: string): Promise<"solved" | "already_solved"> {
  let outcome: "solved" | "already_solved" | undefined;
  let solved = false;
  while (!outcome || !solved) {
    const frame = await ws.next();
    expect(frame.type).not.toBe("error");
    if (frame.type === "puzzle_answer_result") {
      expect(frame).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
      outcome = "solved";
    } else if (frame.type === "puzzle_already_solved") {
      expect(frame).toEqual({ type: "puzzle_already_solved", puzzleId });
      outcome = "already_solved";
    } else if (frame.type === "puzzle_solved") {
      expect(frame).toMatchObject({ solve: { puzzleId } });
      solved = true;
    }
  }
  await settle(ws);
  return outcome;
}
