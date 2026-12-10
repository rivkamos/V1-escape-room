import type pg from "pg";
import { AppError } from "../../errors";
import type { ModuleFactory, WsMessage } from "../../module";
import type { Connection, Hub } from "../../ws/hub";
import type {
  PuzzleAlreadySolvedFrame,
  PuzzleAnswerResultFrame,
  PuzzleCurrentFrame,
  PuzzleProgressFrame,
  PuzzleSolvedFrame,
  PuzzleView,
} from "../../../shared/puzzles";
import {
  publishRoomUpdated,
  publishToRoom,
  requireRoomMember,
  roomSolves,
  sendToPlayer,
  solvePuzzle,
  touchRoom,
} from "../rooms";
import { resolveCurrentPuzzle, roomProgress, toSolveView } from "./progress";
import type { Puzzle } from "./puzzle";
import { gameOrder, recordWrongAttempt } from "./repo";
import { puzzleType } from "./types";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type { Puzzle } from "./puzzle";
export { roomProgress } from "./progress";

/**
 * Puzzle content: approved puzzles as data, client-safe views (never accepted answers), answer
 * checking, and shared progression (issue #5): a correct answer moves the whole room on.
 *
 * WebSocket (inside a room, see modules/rooms):
 * - on every `room_join` → `puzzle_progress { progress }` then `puzzle_current { puzzle }` to that connection
 * - `puzzle_answer { puzzleId, answer }` to the room's current puzzle:
 *   - wrong → `puzzle_answer_result { puzzleId, correct: false }` to the answering player's tabs only,
 *     and a `wrong_attempt` event. The room does not move.
 *   - right → `puzzle_answer_result { correct: true }` to the solver's tabs, then to the whole room
 *     `puzzle_solved { solve }` (solver and explanation), `puzzle_progress`, `puzzle_current` (the
 *     next puzzle, or null after the last one, when the room also gets `room_updated` with status
 *     `finished`, then every module's `onRoomFinished`, e.g. the journey's `journey_summary`).
 *     The solve is the room's one `correct_answer` event for the puzzle.
 *   - to a puzzle the room already solved (another player was first, or the tab was behind), right or
 *     wrong → `puzzle_already_solved { puzzleId }` then `puzzle_current` to that connection. Not an error.
 *   Errors: `not_in_room`, `room_closed`, `bad_request` (malformed id or answer), `puzzle_not_current`
 *   (a puzzle the room is not on and never solved; a fresh `puzzle_current` goes to that connection first).
 *
 * For other modules: `currentPuzzle(db, roomId)`, `toPublicView(puzzle)`, `publishCurrentPuzzle(db, hub, roomId)`,
 * `roomProgress(db, roomId)` (solves with solver, time and explanation). Room-level state (current
 * puzzle id and since when, solves, finished) is in modules/rooms/progress.ts.
 * Wire types: src/shared/puzzles.ts. Interaction types: ./types (one definition per type).
 */
export const puzzlesModule: ModuleFactory = ({ db, clock, hub, roomFinished }) => ({
  name: "puzzles",
  routes: [],
  ws: {
    async puzzle_answer(conn, message) {
      const { roomId, playerId } = requireRoomMember(conn);
      const { puzzleId, answer } = parseAnswerFrame(message);
      await touchRoom(db, clock, roomId);
      const puzzle = await currentPuzzle(db, roomId);
      if (!puzzle || puzzle.id !== puzzleId) return refuseStale(db, conn, { roomId, puzzleId }, puzzle);

      if (!puzzleType(puzzle.type).check(puzzle, answer)) {
        const recorded = await recordWrongAttempt(db, { roomId, playerId, puzzleId, at: clock.now() });
        // Another player's answer solved the puzzle meanwhile: not wrong, moving on together.
        if (!recorded) return refuseStale(db, conn, { roomId, puzzleId }, await currentPuzzle(db, roomId));
        sendToPlayer(hub, playerId, answerResult(puzzleId, false));
        return;
      }
      // The exit puzzle closes the game (issue #13), even if a puzzle was approved after the room reached it.
      const order = puzzle.isExitPuzzle ? [] : await gameOrder(db);
      const outcome = await solvePuzzle(db, clock, { roomId, playerId, puzzleId, gameOrder: order });
      // Another player's answer got there first (or the room moved on meanwhile).
      if (outcome.kind !== "solved") return refuseStale(db, conn, { roomId, puzzleId }, await currentPuzzle(db, roomId));

      sendToPlayer(hub, playerId, answerResult(puzzleId, true));
      // Nobody had pressed start, so this solve started the game clock: everyone needs the clock
      // first, else other players keep seeing the start panel.
      if (outcome.startedGame && outcome.nextPuzzleId !== null) await publishRoomUpdated({ db, hub, clock }, roomId);
      const solved: PuzzleSolvedFrame = { type: "puzzle_solved", solve: toSolveView(outcome.solve, puzzle) };
      publishToRoom(hub, roomId, solved);
      publishToRoom(hub, roomId, await progressFrame(db, roomId));
      await publishCurrentPuzzle(db, hub, roomId);
      if (outcome.nextPuzzleId === null) {
        await publishRoomUpdated({ db, hub, clock }, roomId);
        // The end of the journey (issue #13): e.g. the end screen's summary.
        await roomFinished(roomId);
      }
    },
  },
  async onRoomJoin(conn, { roomId }) {
    conn.send(await progressFrame(db, roomId));
    conn.send(await currentPuzzleFrame(db, roomId));
  },
});

/**
 * The puzzle the room `roomId` is on, with server-only fields, or undefined when none is loaded there
 * (no approved puzzle left, or the room finished). Stable: approving or reordering other puzzles does
 * not change it; a solve moves it on. Since when the room is on it: `roomPosition` (modules/rooms).
 */
export async function currentPuzzle(db: pg.Pool, roomId: string): Promise<Puzzle | undefined> {
  return resolveCurrentPuzzle(db, roomId);
}

/**
 * The client-safe view of a puzzle: what its type allows players to see, never answers. The exit
 * puzzle is marked `exit: true` (issue #13, S08).
 */
export function toPublicView(puzzle: Puzzle): PuzzleView {
  const view = puzzleType(puzzle.type).toPublicView(puzzle);
  return puzzle.isExitPuzzle ? { ...view, exit: true } : view;
}

/** Tells everyone in the room its current puzzle (e.g. after the room moved on). */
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

/**
 * Refuses an answer to a puzzle that is not the room's current one, showing the connection the
 * current puzzle. One the room already solved is "solved, moving on together", not an error.
 */
async function refuseStale(
  db: pg.Pool,
  conn: Connection,
  stale: { roomId: string; puzzleId: string },
  current: Puzzle | undefined,
): Promise<void> {
  const solved = (await roomSolves(db, stale.roomId)).some((s) => s.puzzleId === stale.puzzleId);
  if (solved) {
    const frame: PuzzleAlreadySolvedFrame = { type: "puzzle_already_solved", puzzleId: stale.puzzleId };
    conn.send(frame);
    conn.send(publicFrame(current));
    return;
  }
  conn.send(publicFrame(current));
  throw new AppError(409, "puzzle_not_current");
}

function answerResult(puzzleId: string, correct: boolean): PuzzleAnswerResultFrame {
  return { type: "puzzle_answer_result", puzzleId, correct };
}

async function progressFrame(db: pg.Pool, roomId: string): Promise<PuzzleProgressFrame> {
  return { type: "puzzle_progress", progress: await roomProgress(db, roomId) };
}

function publicFrame(puzzle: Puzzle | undefined): PuzzleCurrentFrame {
  return { type: "puzzle_current", puzzle: puzzle ? toPublicView(puzzle) : null };
}
