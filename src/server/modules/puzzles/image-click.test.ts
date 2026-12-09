import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle, type PuzzleFixture } from "../../../../test/support/puzzles";
import { enterRoom, joinOverHttp, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

/**
 * Clicking objects in a picture (`image_click`, user story 34): the hit regions are data in the
 * puzzle's `content`, the player picks objects and sends their region ids, the server checks them.
 */

const HOUR = 60 * 60_000;

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** A table in Spain with four objects; the lamp and the astrolabe hide something. */
const SPAIN_TABLE: PuzzleFixture = {
  zone: 3,
  order: 1,
  type: "image_click",
  title: "השולחן בספרד",
  prompt: "שני חפצים על השולחן מסתירים משהו. מצאו אותם.",
  content: {
    image: "/backgrounds/spain.svg",
    imageAlt: "שולחן עם ספרים, אסטרולב ומנורת שמן",
    regions: [
      { id: "books", label: "ערימת ספרים", x: 30, y: 60, width: 12, height: 15, reveal: "ספר שירה של יהודה הלוי" },
      { id: "astrolabe", label: "אסטרולב", x: 50, y: 55, width: 8, height: 12, reveal: "חריטה: האות ס" },
      { id: "lamp", label: "מנורת שמן", x: 62, y: 58, width: 6, height: 10, reveal: "פתק: האות פ" },
      { id: "tile", label: "אריח שבור", x: 80, y: 85, width: 10, height: 8, reveal: "רק אבק" },
    ],
  },
  acceptedAnswers: ["lamp", "astrolabe"],
};

/** One player in a room whose current puzzle is `SPAIN_TABLE`. */
async function soloRoom(fixture: PuzzleFixture = SPAIN_TABLE) {
  const puzzleId = await seedPuzzle(server, fixture);
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");
  const current = await ws.next<{ puzzle: Record<string, unknown> }>("puzzle_current");
  return { puzzleId, code, sarah: ws, view: current.puzzle };
}

describe("image_click puzzle", () => {
  it("shows the picture and every clickable region, defined as data, and how many objects to find", async () => {
    const { puzzleId, view } = await soloRoom();

    expect(view).toEqual({
      id: puzzleId,
      zone: 3,
      order: 1,
      type: "image_click",
      title: "השולחן בספרד",
      prompt: "שני חפצים על השולחן מסתירים משהו. מצאו אותם.",
      image: "/backgrounds/spain.svg",
      imageAlt: "שולחן עם ספרים, אסטרולב ומנורת שמן",
      regions: [
        { id: "books", label: "ערימת ספרים", x: 30, y: 60, width: 12, height: 15, reveal: "ספר שירה של יהודה הלוי" },
        { id: "astrolabe", label: "אסטרולב", x: 50, y: 55, width: 8, height: 12, reveal: "חריטה: האות ס" },
        { id: "lamp", label: "מנורת שמן", x: 62, y: 58, width: 6, height: 10, reveal: "פתק: האות פ" },
        { id: "tile", label: "אריח שבור", x: 80, y: 85, width: 10, height: 8, reveal: "רק אבק" },
      ],
      select: 2,
    });
  });

  it("accepts the right objects, in any order", async () => {
    const puzzleId = await seedPuzzle(server, SPAIN_TABLE);

    // One room per try: a correct answer may move the room on.
    for (const [index, answer] of [
      ["lamp", "astrolabe"],
      ["astrolabe", "lamp"],
    ].entries()) {
      const { code } = await openRoom(server, "שרה", `browser-${index}`);
      const { ws } = await enterRoom(server, code, `browser-${index}`);
      ws.send({ type: "puzzle_answer", puzzleId, answer });
      expect(await ws.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
    }
  });

  it("refuses a wrong pick, too few objects or too many", async () => {
    const { puzzleId, sarah } = await soloRoom();

    for (const answer of [["books", "tile"], ["lamp", "books"], ["lamp"], ["lamp", "astrolabe", "books"]]) {
      sarah.send({ type: "puzzle_answer", puzzleId, answer });
      expect(await sarah.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: false });
    }
  });

  it("shows a wrong pick only to the player who made it", async () => {
    const { puzzleId, code, sarah } = await soloRoom();
    await joinOverHttp(server, code, "רבקה", "browser-rivka");
    const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
    await rivka.next("puzzle_current");

    sarah.send({ type: "puzzle_answer", puzzleId, answer: ["books", "tile"] });
    expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: false });

    // Rivka got nothing: her first answer result is the one for her own pick.
    rivka.send({ type: "puzzle_answer", puzzleId, answer: ["lamp", "astrolabe"] });
    expect(await rivka.next("puzzle_answer_result")).toEqual({ type: "puzzle_answer_result", puzzleId, correct: true });
  });

  it("refuses malformed picks: not a list, empty, repeated or unknown objects", async () => {
    const { puzzleId, sarah } = await soloRoom();

    for (const answer of [
      "lamp",
      42,
      null,
      {},
      [],
      [7],
      ["lamp", "lamp"],
      ["lamp", "chest"],
      ["lamp", "astrolabe", "books", "tile", "lamp"],
    ]) {
      sarah.send({ type: "puzzle_answer", puzzleId, answer });
      expect(await sarah.next("error")).toEqual({ type: "error", code: "bad_request", requestType: "puzzle_answer" });
    }
  });

  it("finds one object when the puzzle hides one, and uses the zone's picture when none is given", async () => {
    const { puzzleId, sarah, view } = await soloRoom({
      zone: 1,
      type: "image_click",
      content: {
        regions: [
          { id: "basket", label: "סל פירות", x: 20, y: 70, width: 15, height: 15 },
          { id: "stones", label: "שתים עשרה אבנים", x: 60, y: 80, width: 25, height: 10 },
        ],
      },
      acceptedAnswers: ["stones"],
    });
    expect(view).toMatchObject({ image: "/backgrounds/land-of-israel.svg", imageAlt: "", select: 1 });

    sarah.send({ type: "puzzle_answer", puzzleId, answer: ["basket"] });
    expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: false });
    sarah.send({ type: "puzzle_answer", puzzleId, answer: ["stones"] });
    expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: true });
  });

  it("leaves out a malformed region, and does not ask for it", async () => {
    const regions = (SPAIN_TABLE.content as { regions: object[] }).regions;
    const { puzzleId, sarah, view } = await soloRoom({
      ...SPAIN_TABLE,
      content: { regions: regions.map((r, i) => (i === 1 ? { ...r, x: "50" } : r)) },
    });
    expect(view).toMatchObject({
      regions: [{ id: "books" }, { id: "lamp" }, { id: "tile" }],
      select: 1,
    });

    sarah.send({ type: "puzzle_answer", puzzleId, answer: ["lamp"] });
    expect(await sarah.next("puzzle_answer_result")).toMatchObject({ correct: true });
  });

  it("shows only pictures served by the site itself, falling back to the zone's picture", async () => {
    const { puzzleId, code } = await soloRoom();

    for (const image of ["https://example.com/a.svg", "//example.com/a.svg", "javascript:alert(1)", "/backgrounds/../x.svg"]) {
      // Fixture: the admin screen (a later issue) edits the puzzle's content.
      await server.db.query("UPDATE puzzles SET content = $2 WHERE id = $1", [
        puzzleId,
        JSON.stringify({ ...SPAIN_TABLE.content, image }),
      ]);
      const { ws } = await enterRoom(server, code, "browser-sarah");
      expect(await ws.next("puzzle_current")).toMatchObject({ puzzle: { image: "/backgrounds/spain.svg" } });
      await ws.close();
    }
  });

  it("counts a pick as room activity: a pick at 23 hours keeps the room open 23 hours later", async () => {
    const { puzzleId, code, sarah } = await soloRoom();

    await server.clock.advance(23 * HOUR);
    sarah.send({ type: "puzzle_answer", puzzleId, answer: ["books", "tile"] });
    await sarah.next("puzzle_answer_result");
    await server.clock.advance(23 * HOUR);

    const res = await server.request(`/api/rooms/${code}/join`, {
      method: "POST",
      body: { nickname: "רבקה", browserId: "browser-rivka" },
    });
    expect(res.status).toBe(200);
  });
});

describe("image_click secrecy", () => {
  it("sends what objects reveal only when every object reveals something, so a reveal never marks the right ones", async () => {
    const { view } = await soloRoom({
      ...SPAIN_TABLE,
      content: {
        regions: [
          { id: "books", label: "ערימת ספרים", x: 30, y: 60, width: 12, height: 15 },
          { id: "lamp", label: "מנורת שמן", x: 62, y: 58, width: 6, height: 10, reveal: "סוד-מתחת-למנורה" },
        ],
      },
      acceptedAnswers: ["lamp"],
    });

    expect(view).toMatchObject({ select: 1 });
    expect(JSON.stringify(view)).not.toContain("סוד-מתחת-למנורה");
  });

  it("sends the same view whichever objects are correct, and never server-only region data", async () => {
    const content = {
      image: "/backgrounds/spain.svg",
      regions: [
        { id: "books", label: "ערימת ספרים", x: 30, y: 60, width: 12, height: 15, correct: "סוד-אזור-ספרים" },
        { id: "lamp", label: "מנורת שמן", x: 62, y: 58, width: 6, height: 10, note: "סוד-אזור-מנורה" },
      ],
      solution: "סוד-של-התוכן",
    };
    const { puzzleId, code, view: lampView } = await soloRoom({ ...SPAIN_TABLE, content, acceptedAnswers: ["lamp"] });
    // Fixture: the same puzzle, with the other object correct.
    await server.db.query("UPDATE puzzles SET accepted_answers = $2 WHERE id = $1", [puzzleId, JSON.stringify(["books"])]);
    const { ws } = await enterRoom(server, code, "browser-sarah");
    const booksView = (await ws.next<{ puzzle: unknown }>("puzzle_current")).puzzle;

    expect(lampView).toEqual(booksView);
    expect(booksView).toEqual({
      id: puzzleId,
      zone: 3,
      order: 1,
      type: "image_click",
      title: "השולחן בספרד",
      prompt: "שני חפצים על השולחן מסתירים משהו. מצאו אותם.",
      image: "/backgrounds/spain.svg",
      imageAlt: "",
      regions: [
        { id: "books", label: "ערימת ספרים", x: 30, y: 60, width: 12, height: 15 },
        { id: "lamp", label: "מנורת שמן", x: 62, y: 58, width: 6, height: 10 },
      ],
      select: 1,
    });
  });
});
