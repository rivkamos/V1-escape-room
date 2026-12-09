import type pg from "pg";
import { AppError } from "../../errors";
import type { ModuleFactory, WsMessage } from "../../module";
import type { Hub } from "../../ws/hub";
import type { PuzzleAnswerResultFrame, PuzzleCurrentFrame, PuzzleView } from "../../../shared/puzzles";
import { currentPuzzlePosition, publishToRoom, requireRoomMember, sendToPlayer, touchRoom } from "../rooms";
import type { Puzzle } from "./puzzle";
import { puzzleAtPosition, recordAnswer } from "./repo";
import { puzzleType } from "./types";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type { Puzzle } from "./puzzle";

/**
 * Puzzle content: approved puzzles as data, client-safe views (never accepted answers), answer checking.
 *
 * WebSocket (inside a room, see modules/rooms):
 * - on every `room_join` → `puzzle_current { puzzle }` to that connection (the room's current puzzle or null)
 * - `puzzle_answer { puzzleId, answer }` → `puzzle_answer_result { puzzleId, correct }` to the answering
 *   player's tabs only, and a `correct_answer` / `wrong_attempt` event. Errors: `not_in_room`,
 *   `bad_request` (malformed id or answer), `puzzle_not_current` (not the room's current puzzle; a fresh
 *   `puzzle_current` goes to that connection just before the error).
 *   Advancing the room on a correct answer is issue #5.
 *
 * For other modules: `currentPuzzle(db, roomId)`, `toPublicView(puzzle)`, `publishCurrentPuzzle(db, hub, roomId)`.
 * Wire types: src/shared/puzzles.ts. Interaction types: ./types (one definition per type).
 */
export const puzzlesModule: ModuleFactory = ({ db, clock, hub }) => ({
  name: "puzzles",
  routes: [],
  ws: {
    async puzzle_answer(conn, message) {
      const { roomId, playerId } = requireRoomMember(conn);
      const { puzzleId, answer } = parseAnswerFrame(message);
      await touchRoom(db, clock, roomId);
      const puzzle = await currentPuzzle(db, roomId);
      // The room may have moved on (or the puzzle been unapproved) since the player saw it: show
      // this connection the puzzle it is on now, then refuse.
      if (!puzzle || puzzle.id !== puzzleId) {
        conn.send(publicFrame(puzzle));
        throw new AppError(409, "puzzle_not_current");
      }
      const correct = puzzleType(puzzle.type).check(puzzle, answer);
      await recordAnswer(db, { roomId, playerId, puzzleId, correct, at: clock.now() });
      const result: PuzzleAnswerResultFrame = { type: "puzzle_answer_result", puzzleId, correct };
      sendToPlayer(hub, playerId, result);
    },
  },
  async onRoomJoin(conn, { roomId }) {
    conn.send(await currentPuzzleFrame(db, roomId));
  },
});

/** The puzzle the room `roomId` is on, with server-only fields, or undefined when none is loaded there. */
export async function currentPuzzle(db: pg.Pool, roomId: string): Promise<Puzzle | undefined> {
  return puzzleAtPosition(db, await currentPuzzlePosition(db, roomId));
}

/** The client-safe view of a puzzle: what its type allows players to see, never answers. */
export function toPublicView(puzzle: Puzzle): PuzzleView {
  return puzzleType(puzzle.type).toPublicView(puzzle);
}

/** Tells everyone in the room its current puzzle (e.g. after the room moved on, issue #5). */
export async function publishCurrentPuzzle(db: pg.Pool, hub: Hub, roomId: string): Promise<void> {
  publishToRoom(hub, roomId, await currentPuzzleFrame(db, roomId));
}

/** Validates the envelope of a `puzzle_answer` frame; the answer's own shape is checked by the puzzle type. */
function parseAnswerFrame(message: WsMessage): { puzzleId: string; answer: unknown } {
  const { puzzleId, answer } = message;
  if (typeof puzzleId !== "string" || !UUID_PATTERN.test(puzzleId)) throw new AppError(400, "bad_request");
  return { puzzleId, answer };
}

async function currentPuzzleFrame(db: pg.Pool, roomId: string): Promise<PuzzleCurrentFrame> {
  return publicFrame(await currentPuzzle(db, roomId));
}

function publicFrame(puzzle: Puzzle | undefined): PuzzleCurrentFrame {
  return { type: "puzzle_current", puzzle: puzzle ? toPublicView(puzzle) : null };
}
