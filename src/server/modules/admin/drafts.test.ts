import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import type { AdminPuzzle } from "../../../shared/admin";
import { enterRoom, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

/**
 * Content puzzles (issue #19): content/drafts.json is loaded approved (owner's decision), on startup
 * and from the admin button, so the puzzles play with no manual approval. The admin screen can still
 * edit, reject and re-approve them, and loading again never undoes what the owner did.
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

/** Every listed puzzle rejected: a test then approves only the one it plays. */
async function rejectAll(): Promise<void> {
  for (const p of await listed()) await admin(`/api/admin/puzzles/${p.id}/reject`, { method: "POST" });
}

async function loadDrafts(): Promise<{ added: number; alreadyLoaded: number }> {
  const res = await admin("/api/admin/drafts", { method: "POST" });
  expect(res.status).toBe(200);
  return (await res.json()) as { added: number; alreadyLoaded: number };
}

async function listed(): Promise<AdminPuzzle[]> {
  const res = await admin("/api/admin/puzzles");
  expect(res.status).toBe(200);
  return ((await res.json()) as { puzzles: AdminPuzzle[] }).puzzles;
}

/** A new room with one player; resolves with its socket and the current puzzle it was shown. */
async function newPlayer() {
  const browserId = `browser-${Math.random().toString(36).slice(2)}`;
  const { code } = await openRoom(server, "שרה", browserId);
  const { ws } = await enterRoom(server, code, browserId);
  const { puzzle } = await ws.next<{ puzzle: Record<string, unknown> | null }>("puzzle_current");
  return { ws, puzzle };
}

/** A wrong answer of the right shape for each draft's type. */
function wrongAnswer(puzzle: AdminPuzzle): unknown {
  const accepted = puzzle.acceptedAnswers as unknown[];
  switch (puzzle.type) {
    case "text":
      return "תל אביב";
    case "choice":
      return (puzzle.content.options as string[]).find((o) => !accepted.includes(o));
    case "order":
      return [...accepted].reverse();
    case "image_click":
      return ["sun"];
    case "interactive":
      return "0000";
  }
}

describe("loading the content puzzles", () => {
  it("is for the logged-in admin only", async () => {
    const res = await server.request("/api/admin/drafts", { method: "POST" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "admin_unauthorized" } });
    expect(await listed()).toEqual([]);
  });

  it("loads 7 puzzles and an exit puzzle over the 5 zones in order, all approved", async () => {
    expect(await loadDrafts()).toEqual({ added: 8, alreadyLoaded: 0 });

    const puzzles = await listed();
    expect(puzzles.map((p) => [p.zone, p.order, p.type, p.isExitPuzzle, p.status])).toEqual([
      [1, 1, "image_click", false, "approved"],
      [1, 2, "choice", false, "approved"],
      [2, 1, "text", false, "approved"],
      [2, 2, "order", false, "approved"],
      [3, 1, "interactive", false, "approved"],
      [4, 1, "text", false, "approved"],
      [5, 1, "choice", false, "approved"],
      [5, 2, "text", true, "approved"],
    ]);
    for (const p of puzzles) {
      expect(p.hints.every((h) => h.trim() !== "")).toBe(true);
      expect(p.explanation.trim()).not.toBe("");
      expect(p.sources.trim()).not.toBe("");
      expect(p.estimatedSeconds).toBeGreaterThan(0);
      expect(p.playable).toBe(true);
    }
    // The game is 45 minutes: the estimates leave room to spare.
    expect(puzzles.reduce((sum, p) => sum + p.estimatedSeconds, 0)).toBe(2340);
    // Approved: they are in the game at once.
    expect((await newPlayer()).puzzle).toMatchObject({ title: "שבעת המינים בפתח המערה" });
  });

  it("accepts every text answer in both ktiv male and ktiv haser", async () => {
    await loadDrafts();
    const answers = (await listed()).filter((p) => p.type === "text").map((p) => p.acceptedAnswers);

    expect(answers).toEqual([
      ["בבל", "מלך בבל"],
      ["וילנה", "ווילנה", "וילנא", "ווילנא", "וילנו", "וילניוס", "ווילניוס"],
      ["ירושלים", "ירושלם", "ירושליים"],
    ]);
  });

  it("adds nothing when loaded again, and keeps what the owner did: an edit stays a draft until re-approved", async () => {
    await loadDrafts();
    const [first, second] = await listed();
    const { id, status, playable, updatedAt, ...input } = first!;
    void status;
    void playable;
    void updatedAt;
    expect((await admin(`/api/admin/puzzles/${id}`, { method: "PUT", body: { ...input, title: "כותרת חדשה" } })).status).toBe(200);

    expect(await loadDrafts()).toEqual({ added: 0, alreadyLoaded: 8 });

    const puzzles = await listed();
    expect(puzzles).toHaveLength(8);
    expect(puzzles[0]).toMatchObject({ id, title: "כותרת חדשה", status: "draft" });
    expect(puzzles[1]).toMatchObject({ id: second!.id, status: "approved" });
    // The approval button still works on it.
    expect((await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" })).status).toBe(200);
    expect((await listed())[0]).toMatchObject({ id, status: "approved" });
  });

  it("never re-approves a puzzle the owner rejected", async () => {
    await loadDrafts();
    const [first] = await listed();
    await admin(`/api/admin/puzzles/${first!.id}/reject`, { method: "POST" });

    expect(await loadDrafts()).toEqual({ added: 0, alreadyLoaded: 8 });
    expect((await listed())[0]).toMatchObject({ id: first!.id, status: "rejected" });
    // The game skips it: it starts at the next puzzle.
    expect((await newPlayer()).puzzle).toMatchObject({ title: "השבט שלא קיבל נחלה" });
  });

  it("loads the exit puzzle as a draft while another exit puzzle is approved (only one may be)", async () => {
    const other = await admin("/api/admin/puzzles", {
      method: "POST",
      body: {
        zone: 5, order: 9, type: "text", title: "שער אחר", prompt: "?", content: {}, acceptedAnswers: ["שער"],
        hints: ["א", "ב", "ג"], estimatedSeconds: 60, explanation: "הסבר", sources: "מקור", isExitPuzzle: true,
      },
    });
    expect(other.status).toBe(201);
    const { puzzle } = (await other.json()) as { puzzle: AdminPuzzle };
    expect((await admin(`/api/admin/puzzles/${puzzle.id}/approve`, { method: "POST" })).status).toBe(200);

    expect(await loadDrafts()).toEqual({ added: 8, alreadyLoaded: 0 });

    const exits = (await listed()).filter((p) => p.isExitPuzzle);
    expect(exits.map((p) => [p.title, p.status])).toEqual(
      expect.arrayContaining([["שער אחר", "approved"], ["השער הגדול", "draft"]]),
    );
  });
});

describe("each content puzzle plays in a room", () => {
  it("is shown without its answers or hints, refuses a wrong answer and accepts the right one", async () => {
    await loadDrafts();
    await rejectAll();
    const drafts = await listed();

    for (const draft of drafts) {
      // Only this puzzle is approved, so it is the room's current puzzle.
      const approve = await admin(`/api/admin/puzzles/${draft.id}/approve`, { method: "POST" });
      expect(approve.status, draft.title).toBe(200);

      const { ws, puzzle } = await newPlayer();
      expect(puzzle, draft.title).toMatchObject({ id: draft.id, type: draft.type, title: draft.title });
      const shown = JSON.stringify(puzzle);
      for (const hint of draft.hints) expect(shown).not.toContain(hint);
      expect(shown).not.toContain(draft.explanation);
      if (draft.type === "text" || draft.type === "interactive") {
        for (const answer of draft.acceptedAnswers as string[]) expect(shown).not.toContain(answer);
      }

      ws.send({ type: "puzzle_answer", puzzleId: draft.id, answer: wrongAnswer(draft) });
      expect(await ws.next("puzzle_answer_result"), draft.title).toEqual({
        type: "puzzle_answer_result",
        puzzleId: draft.id,
        correct: false,
      });
      const accepted = draft.acceptedAnswers as unknown[];
      const answer = draft.type === "order" || draft.type === "image_click" ? accepted : accepted[0];
      ws.send({ type: "puzzle_answer", puzzleId: draft.id, answer });
      expect(await ws.next("puzzle_answer_result"), draft.title).toEqual({
        type: "puzzle_answer_result",
        puzzleId: draft.id,
        correct: true,
      });
      await ws.close();

      const reject = await admin(`/api/admin/puzzles/${draft.id}/reject`, { method: "POST" });
      expect(reject.status).toBe(200);
    }
  });

  it("as loaded, they play through one room in order, from the seven species to the exit gate", async () => {
    await loadDrafts();
    const drafts = await listed();

    const { ws, puzzle } = await newPlayer();
    expect(puzzle).toMatchObject({ title: "שבעת המינים בפתח המערה" });
    // The progress snapshot sent on joining: nothing solved yet.
    expect(await ws.next("puzzle_progress")).toMatchObject({ progress: { solved: [], total: 8, finished: false } });
    const titles: string[] = [];
    for (const [i, draft] of drafts.entries()) {
      const accepted = draft.acceptedAnswers as unknown[];
      const answer = draft.type === "order" || draft.type === "image_click" ? accepted : accepted[0];
      ws.send({ type: "puzzle_answer", puzzleId: draft.id, answer });
      expect(await ws.next("puzzle_answer_result"), draft.title).toMatchObject({ correct: true });
      const progress = await ws.next<{ progress: { total: number; finished: boolean } }>("puzzle_progress");
      expect(progress.progress).toMatchObject({ total: 8, finished: i === drafts.length - 1 });
      const next = await ws.next<{ puzzle: { title: string } | null }>("puzzle_current");
      titles.push(next.puzzle?.title ?? "סוף");
    }
    expect(titles).toEqual([
      "השבט שלא קיבל נחלה",
      "הצופן של ירמיהו",
      "מגלות בבל בחזרה לציון",
      "הכספת של ספרד",
      "ירושלים של ליטא",
      "ההר שעליו נבנה הבית",
      "השער הגדול",
      "סוף",
    ]);
    await ws.close();
  });

  it("accepts every listed spelling of the text answers, and the safe code as typed", async () => {
    await loadDrafts();
    await rejectAll();
    const cases: [title: string, answers: string[]][] = [
      ["הצופן של ירמיהו", ["בבל", "מלך בבל"]],
      ["ירושלים של ליטא", ["וילנה", "וילנא", "ווילנה", "וילניוס"]],
      ["השער הגדול", ["ירושלים", "ירושלם", "ירושליים", "יְרוּשָׁלַיִם"]],
      ["הכספת של ספרד", ["1492"]],
    ];
    const drafts = await listed();

    for (const [title, answers] of cases) {
      const draft = drafts.find((p) => p.title === title)!;
      await admin(`/api/admin/puzzles/${draft.id}/approve`, { method: "POST" });
      for (const answer of answers) {
        const { ws } = await newPlayer();
        ws.send({ type: "puzzle_answer", puzzleId: draft.id, answer });
        expect(await ws.next("puzzle_answer_result"), answer).toMatchObject({ correct: true });
        await ws.close();
      }
      await admin(`/api/admin/puzzles/${draft.id}/reject`, { method: "POST" });
    }
  });
});

describe("on startup", () => {
  async function restart(config: { seedContent: boolean }) {
    await server.close();
    server = await startTestServer({ clock: server.clock, keepData: true, config });
    const res = await server.request("/api/admin/login", { method: "POST", body: { password: "test-admin-password" } });
    token = ((await res.json()) as { token: string }).token;
  }

  it("loads the content puzzles approved, so a new room plays them with no manual approval", async () => {
    await restart({ seedContent: true });

    const puzzles = await listed();
    expect(puzzles).toHaveLength(8);
    expect(puzzles.every((p) => p.status === "approved")).toBe(true);
    const { ws, puzzle } = await newPlayer();
    expect(puzzle).toMatchObject({ title: "שבעת המינים בפתח המערה" });
    expect(await ws.next("puzzle_progress")).toMatchObject({ progress: { total: 8 } });
  });

  it("on the next start, leaves the owner's rejections and edits alone and adds nothing", async () => {
    await restart({ seedContent: true });
    const [first, second] = await listed();
    await admin(`/api/admin/puzzles/${first!.id}/reject`, { method: "POST" });
    const { id, status, playable, updatedAt, ...input } = second!;
    void status;
    void playable;
    void updatedAt;
    await admin(`/api/admin/puzzles/${id}`, { method: "PUT", body: { ...input, title: "כותרת חדשה" } });

    await restart({ seedContent: true });

    const puzzles = await listed();
    expect(puzzles).toHaveLength(8);
    expect(puzzles[0]).toMatchObject({ id: first!.id, status: "rejected" });
    expect(puzzles[1]).toMatchObject({ id, title: "כותרת חדשה", status: "draft" });
  });

  it("loads nothing when turned off (SEED_CONTENT=false)", async () => {
    await restart({ seedContent: false });
    expect(await listed()).toEqual([]);
  });
});
