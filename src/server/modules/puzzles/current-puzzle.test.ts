import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** Opens a room for one player and returns the `puzzle_current` frame they get on joining. */
async function joinAndGetPuzzle() {
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const { ws } = await enterRoom(server, code, "browser-sarah");
  return { ws, code, frame: await ws.next("puzzle_current") };
}

describe("puzzle_current", () => {
  it("shows a player who enters the room the first approved puzzle, as data from the database", async () => {
    const id = await seedPuzzle(server, {
      zone: 1,
      order: 1,
      type: "text",
      title: "שבטי ישראל",
      prompt: "איזה שבט קיבל נחלה בשני עברי הירדן?",
      acceptedAnswers: ["מנשה"],
    });

    const { frame } = await joinAndGetPuzzle();

    expect(frame).toEqual({
      type: "puzzle_current",
      puzzle: {
        id,
        zone: 1,
        order: 1,
        type: "text",
        title: "שבטי ישראל",
        prompt: "איזה שבט קיבל נחלה בשני עברי הירדן?",
      },
    });
  });

  it("does not load puzzles that are not approved", async () => {
    await seedPuzzle(server, { zone: 1, order: 1, title: "טיוטה", status: "draft" });
    await seedPuzzle(server, { zone: 1, order: 2, title: "נדחתה", status: "rejected" });
    const approved = await seedPuzzle(server, { zone: 1, order: 3, title: "מאושרת", status: "approved" });

    const { frame } = await joinAndGetPuzzle();

    expect(frame).toMatchObject({ puzzle: { id: approved, title: "מאושרת" } });
  });

  it("sends no puzzle when none is approved", async () => {
    await seedPuzzle(server, { status: "draft" });

    const { frame } = await joinAndGetPuzzle();

    expect(frame).toEqual({ type: "puzzle_current", puzzle: null });
  });

  it("starts the game at the lowest zone, then the lowest order within it", async () => {
    await seedPuzzle(server, { zone: 2, order: 1, title: "בבל" });
    await seedPuzzle(server, { zone: 1, order: 2, title: "השבטים, שנייה" });
    await seedPuzzle(server, { zone: 1, order: 1, title: "השבטים, ראשונה" });

    const { frame } = await joinAndGetPuzzle();

    expect(frame).toMatchObject({ puzzle: { title: "השבטים, ראשונה" } });
  });

  it("shows a puzzle edited in the database without a code change, on the next join", async () => {
    const id = await seedPuzzle(server, { prompt: "נוסח ישן" });
    const { code, frame } = await joinAndGetPuzzle();
    expect(frame).toMatchObject({ puzzle: { prompt: "נוסח ישן" } });

    await server.db.query("UPDATE puzzles SET prompt = 'נוסח חדש' WHERE id = $1", [id]);
    const again = await enterRoom(server, code, "browser-sarah");

    expect(await again.ws.next("puzzle_current")).toMatchObject({ puzzle: { id, prompt: "נוסח חדש" } });
  });
});
