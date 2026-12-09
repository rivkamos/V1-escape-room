import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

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

/** A request as the logged-in admin. */
function admin(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  return server.request(path, { ...init, headers: { authorization: `Bearer ${token}` } });
}

const TRIBES = {
  zone: 1,
  order: 2,
  type: "text",
  title: "שבטי ישראל",
  prompt: "איזה שבט קיבל נחלה בשני עברי הירדן?",
  content: {},
  acceptedAnswers: ["מנשה", "שבט מנשה"],
  hints: ["חצי שבט", "בנו של יוסף", "מנשה"],
  estimatedSeconds: 240,
  explanation: "חצי שבט מנשה נחל בעבר הירדן המזרחי.",
  sources: "במדבר לב",
  isExitPuzzle: false,
};

async function create(puzzle: Record<string, unknown> = TRIBES): Promise<Record<string, unknown>> {
  const res = await admin("/api/admin/puzzles", { method: "POST", body: puzzle });
  expect(res.status).toBe(201);
  return ((await res.json()) as { puzzle: Record<string, unknown> }).puzzle;
}

/** The `puzzle_current` a new player gets on entering a new room. */
async function puzzleInGame(): Promise<Record<string, unknown> | null> {
  const browserId = `browser-${Math.random().toString(36).slice(2)}`;
  const { code } = await openRoom(server, "שרה", browserId);
  const { ws } = await enterRoom(server, code, browserId);
  const frame = await ws.next<{ puzzle: Record<string, unknown> | null }>("puzzle_current");
  await ws.close();
  return frame.puzzle;
}

describe("creating and editing", () => {
  it("creates a puzzle as a draft, with everything the editor entered", async () => {
    const puzzle = await create();

    expect(puzzle).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      ...TRIBES,
      status: "draft",
      playable: true,
      updatedAt: "2026-03-01T10:00:00.000Z",
    });
    const res = await admin(`/api/admin/puzzles/${puzzle.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ puzzle });
  });

  it("lists every puzzle by zone and order, with its status", async () => {
    await seedPuzzle(server, { zone: 2, order: 1, title: "בבל", status: "approved" });
    await seedPuzzle(server, { zone: 1, order: 3, title: "שלישית", status: "rejected" });
    await create();

    const res = await admin("/api/admin/puzzles");
    expect(res.status).toBe(200);
    const { puzzles } = (await res.json()) as { puzzles: Record<string, unknown>[] };
    expect(puzzles.map((p) => [p.zone, p.order, p.title, p.status])).toEqual([
      [1, 2, "שבטי ישראל", "draft"],
      [1, 3, "שלישית", "rejected"],
      [2, 1, "בבל", "approved"],
    ]);
  });

  it("saves an edit, and an edit of an approved puzzle sends it back to draft", async () => {
    const { id } = await create();
    await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    await server.clock.advance(60_000);

    const res = await admin(`/api/admin/puzzles/${id}`, {
      method: "PUT",
      body: { ...TRIBES, prompt: "נוסח חדש", hints: ["קטן", "גדול", "מלא"] },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      puzzle: {
        id,
        ...TRIBES,
        prompt: "נוסח חדש",
        hints: ["קטן", "גדול", "מלא"],
        status: "draft",
        playable: true,
        updatedAt: "2026-03-01T10:01:00.000Z",
      },
    });
  });

  it("keeps an approved puzzle approved when it is saved without a change", async () => {
    const { id } = await create();
    await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    await server.clock.advance(60_000);

    const res = await admin(`/api/admin/puzzles/${id}`, { method: "PUT", body: TRIBES });

    expect(await res.json()).toMatchObject({ puzzle: { status: "approved", updatedAt: "2026-03-01T10:00:00.000Z" } });
    expect(await puzzleInGame()).toMatchObject({ id });
  });

  it("sends a rejected puzzle back to draft when it is edited", async () => {
    const { id } = await create();
    await admin(`/api/admin/puzzles/${id}/reject`, { method: "POST" });

    const res = await admin(`/api/admin/puzzles/${id}`, {
      method: "PUT",
      body: { ...TRIBES, sources: "במדבר לב, לג" },
    });
    expect(await res.json()).toMatchObject({ puzzle: { status: "draft" } });
  });

  it("answers puzzle_not_found for an unknown or malformed id", async () => {
    for (const id of ["00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
      for (const [method, path, body] of [
        ["GET", `/api/admin/puzzles/${id}`, undefined],
        ["PUT", `/api/admin/puzzles/${id}`, TRIBES],
        ["POST", `/api/admin/puzzles/${id}/approve`, undefined],
        ["POST", `/api/admin/puzzles/${id}/reject`, undefined],
      ] as const) {
        const res = await admin(path, { method, body });
        expect({ path, status: res.status }).toEqual({ path, status: 404 });
        expect(await res.json()).toEqual({ error: { code: "puzzle_not_found" } });
      }
    }
  });
});

describe("approval", () => {
  it("loads a puzzle into the game only once it is approved, and takes it out when rejected", async () => {
    const { id } = await create();
    expect(await puzzleInGame()).toBeNull();

    const approved = await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({ puzzle: { id, status: "approved" } });
    expect(await puzzleInGame()).toEqual({
      id,
      zone: 1,
      order: 2,
      type: "text",
      title: "שבטי ישראל",
      prompt: "איזה שבט קיבל נחלה בשני עברי הירדן?",
    });

    const rejected = await admin(`/api/admin/puzzles/${id}/reject`, { method: "POST" });
    expect(await rejected.json()).toMatchObject({ puzzle: { id, status: "rejected" } });
    expect(await puzzleInGame()).toBeNull();
  });

  it("takes an approved puzzle out of the game while an edit waits for approval", async () => {
    const { id } = await create();
    await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    expect(await puzzleInGame()).toMatchObject({ id });

    await admin(`/api/admin/puzzles/${id}`, { method: "PUT", body: { ...TRIBES, prompt: "נוסח חדש" } });
    expect(await puzzleInGame()).toBeNull();

    await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    expect(await puzzleInGame()).toMatchObject({ id, prompt: "נוסח חדש" });
  });

  it("checks answers in the game against what the admin entered", async () => {
    const { id } = await create();
    await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const { ws } = await enterRoom(server, code, "browser-sarah");
    await ws.next("puzzle_current");

    ws.send({ type: "puzzle_answer", puzzleId: id, answer: "שֵׁבֶט מְנַשֶּׁה" });
    expect(await ws.next("puzzle_answer_result")).toEqual({
      type: "puzzle_answer_result",
      puzzleId: id,
      correct: true,
    });
  });

  it("refuses to approve a puzzle without all three hints", async () => {
    const { id } = await create({ ...TRIBES, hints: ["קטן", " ", ""] });

    const res = await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "puzzle_hints_missing" } });
    expect(await puzzleInGame()).toBeNull();
  });

  it("refuses to approve a puzzle whose stored answers are malformed (e.g. entered straight in the database)", async () => {
    const id = await seedPuzzle(server, { status: "draft", acceptedAnswers: "ירושלים" });

    const res = await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "invalid_accepted_answers" } });
    expect(await puzzleInGame()).toBeNull();
  });
});

describe("validation on save", () => {
  async function save(changes: Record<string, unknown>): Promise<{ status: number; code: unknown }> {
    const res = await admin("/api/admin/puzzles", { method: "POST", body: { ...TRIBES, ...changes } });
    const body = (await res.json()) as { error?: { code: unknown } };
    return { status: res.status, code: body.error?.code };
  }

  it("refuses malformed accepted answers of a typing puzzle", async () => {
    for (const acceptedAnswers of [
      [],
      "מנשה",
      ["מנשה", 7],
      ["מנשה", "   "],
      ["?!"],
      ["א".repeat(201)],
      Array.from({ length: 51 }, (_, i) => `מנשה ${i}`),
      null,
      { answer: "מנשה" },
    ]) {
      expect({ acceptedAnswers, ...(await save({ acceptedAnswers })) }).toEqual({
        acceptedAnswers,
        status: 400,
        code: "invalid_accepted_answers",
      });
    }
  });

  it("refuses type data that is not a JSON object", async () => {
    for (const content of [null, [], "טקסט", 3]) {
      expect({ content, ...(await save({ content })) }).toEqual({
        content,
        status: 400,
        code: "invalid_puzzle_content",
      });
    }
  });

  it("refuses missing or out-of-range fields", async () => {
    const withoutAnswers: Record<string, unknown> = { ...TRIBES };
    delete withoutAnswers.acceptedAnswers;
    const bad: Record<string, unknown>[] = [
      { zone: 0 },
      { zone: 6 },
      { zone: "1" },
      { order: 1.5 },
      { order: -1 },
      { type: "riddle" },
      { title: "  " },
      { title: "א".repeat(201) },
      { prompt: "" },
      { hints: ["א", "ב"] },
      { hints: ["א", "ב", 3] },
      { estimatedSeconds: 0 },
      { estimatedSeconds: 30.5 },
      { explanation: 5 },
      { sources: null },
      { isExitPuzzle: "no" },
    ];
    for (const changes of bad) {
      expect({ changes, ...(await save(changes)) }).toEqual({ changes, status: 400, code: "invalid_puzzle" });
    }
    const res = await admin("/api/admin/puzzles", { method: "POST", body: withoutAnswers });
    expect(res.status).toBe(400);
    expect((await admin("/api/admin/puzzles", { method: "POST" })).status).toBe(400);

    const { puzzles } = (await (await admin("/api/admin/puzzles")).json()) as { puzzles: unknown[] };
    expect(puzzles).toEqual([]);
  });

  it("accepts a safe puzzle with codes of digits, all of one length, and refuses anything else", async () => {
    const safe = { ...TRIBES, type: "interactive", acceptedAnswers: ["0512", "1948"] };
    expect(await create(safe)).toMatchObject({ ...safe, status: "draft", playable: true });

    for (const acceptedAnswers of [[], ["12a4"], ["0512", "123"], [512], ["1".repeat(13)], "0512"]) {
      expect({ acceptedAnswers, ...(await save({ type: "interactive", acceptedAnswers })) }).toEqual({
        acceptedAnswers,
        status: 400,
        code: "invalid_accepted_answers",
      });
    }
  });

  it("accepts an image-click puzzle whose answers name its regions, and refuses one no pick can solve", async () => {
    const jar = { id: "jar", label: "כד", x: 10, y: 20, width: 15, height: 25 };
    const lamp = { id: "lamp", label: "נר", x: 50, y: 20, width: 10, height: 20 };
    const content = { image: "/backgrounds/spain.svg", imageAlt: "חדר", regions: [jar, lamp] };
    const hotspots = { ...TRIBES, type: "image_click", content, acceptedAnswers: ["jar"] };
    expect(await create(hotspots)).toMatchObject({ ...hotspots, status: "draft", playable: true });

    for (const acceptedAnswers of [[], ["vase"], ["jar", "jar"], "jar", [7]]) {
      expect({ acceptedAnswers, ...(await save({ type: "image_click", content, acceptedAnswers })) }).toEqual({
        acceptedAnswers,
        status: 400,
        code: "invalid_accepted_answers",
      });
    }
    for (const bad of [
      { regions: [] },
      { regions: [jar, { ...lamp, x: 120 }] },
      { regions: [jar, { ...jar }] },
      { image: "https://example.com/x.png", regions: [jar] },
    ]) {
      expect({ bad, ...(await save({ type: "image_click", content: bad, acceptedAnswers: ["jar"] })) }).toEqual({
        bad,
        status: 400,
        code: "invalid_puzzle_content",
      });
    }
  });

  it("accepts a choice puzzle whose answers are among its options, and refuses anything else", async () => {
    const content = { options: ["ראובן", "מנשה", "יהודה"] };
    const choice = { ...TRIBES, type: "choice", content, acceptedAnswers: ["מנשה"] };
    expect(await create(choice)).toMatchObject({ ...choice, status: "draft", playable: true });
    expect((await save({ type: "choice", content: { options: [1948, "1967"] }, acceptedAnswers: [1948] })).status).toBe(
      201,
    );

    for (const acceptedAnswers of [[], ["אפרים"], "מנשה", [null], ["  "]]) {
      expect({ acceptedAnswers, ...(await save({ type: "choice", content, acceptedAnswers })) }).toEqual({
        acceptedAnswers,
        status: 400,
        code: "invalid_accepted_answers",
      });
    }
    for (const bad of [{}, { options: [] }, { options: ["מנשה", { text: "x" }] }, { options: ["מנשה", "מנשה "] }]) {
      expect({ bad, ...(await save({ type: "choice", content: bad, acceptedAnswers: ["מנשה"] })) }).toEqual({
        bad,
        status: 400,
        code: "invalid_puzzle_content",
      });
    }
  });

  it("accepts an order puzzle whose answer is its items in some order, and refuses anything else", async () => {
    const content = { items: ["בבל", "ספרד", "פולין"] };
    const order = { ...TRIBES, type: "order", content, acceptedAnswers: ["בבל", "ספרד", "פולין"] };
    expect(await create(order)).toMatchObject({ ...order, status: "draft", playable: true });

    for (const acceptedAnswers of [
      [],
      ["בבל", "ספרד"],
      ["בבל", "ספרד", "פולין", "בבל"],
      ["בבל", "ספרד", "רומא"],
      "בבל",
    ]) {
      expect({ acceptedAnswers, ...(await save({ type: "order", content, acceptedAnswers })) }).toEqual({
        acceptedAnswers,
        status: 400,
        code: "invalid_accepted_answers",
      });
    }
    for (const bad of [{}, { items: ["בבל"] }, { items: ["בבל", "בבל"] }, { items: ["בבל", null] }]) {
      expect({ bad, ...(await save({ type: "order", content: bad, acceptedAnswers: ["בבל", "בבל"] })) }).toEqual({
        bad,
        status: 400,
        code: "invalid_puzzle_content",
      });
    }
  });
});

describe("secrecy", () => {
  it("sends accepted answers, hints and explanations to the admin only, never to players", async () => {
    const secret = {
      ...TRIBES,
      acceptedAnswers: ["תשובה-סודית-מנהלת"],
      hints: ["רמז-סודי-1", "רמז-סודי-2", "רמז-סודי-3"],
      explanation: "הסבר-סודי",
      sources: "מקור-סודי",
    };
    const { id } = await create(secret);
    expect(JSON.stringify(await (await admin(`/api/admin/puzzles/${id}`)).json())).toContain("תשובה-סודית-מנהלת");
    await admin(`/api/admin/puzzles/${id}/approve`, { method: "POST" });

    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const roomJson = await (await server.request(`/api/rooms/${code}`)).text();
    const { ws } = await enterRoom(server, code, "browser-sarah");
    const frames = [await ws.next("puzzle_current")];
    ws.send({ type: "puzzle_answer", puzzleId: id, answer: "לא נכון" });
    frames.push(await ws.next("puzzle_answer_result"));

    const everything = roomJson + JSON.stringify(frames);
    for (const text of ["תשובה-סודית", "רמז-סודי", "הסבר-סודי", "מקור-סודי"]) {
      expect(everything).not.toContain(text);
    }
  });
});
