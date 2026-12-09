import type pg from "pg";
import type { Clock } from "../../clock";
import { AppError } from "../../errors";
import type { ModuleFactory, WsMessage } from "../../module";
import type { Hub } from "../../ws/hub";
import {
  HINT_LEVELS,
  type HintLevel,
  type HintListFrame,
  type HintOpenedFrame,
  type HintSource,
  type OpenedHint,
} from "../../../shared/hints";
import { currentPuzzle, type Puzzle } from "../puzzles";
import { publishToRoom, requireRoomMember, touchRoom } from "../rooms";
import { countHints, openedHints, recordOpening, type HintOpening, type OpenOutcome } from "./repo";

export type { HintOpening, OpenOutcome } from "./repo";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Hints (issue #7): every puzzle has three hints that open in order (1 small, 2 big, 3 full
 * solution), for the whole room. A hint's text is sent only once it is open.
 *
 * WebSocket (inside a room, see modules/rooms). Wire types: src/shared/hints.ts.
 * - `hint_request { puzzleId, level }`: a player action (touches the room). Opens `level` of the
 *   room's current puzzle and pushes `hint_opened { hint }` (level, text, who, when) to the whole room.
 *   - the level is already open (e.g. two players asked at once): nothing is opened again; the
 *     requesting connection gets `hint_list` (the opened hints) instead.
 *   - Errors: `not_in_room`, `room_closed`, `bad_request` (malformed id or level), `puzzle_not_current`
 *     (not the room's current puzzle: solved, future, or the room finished), `hint_locked` (the level
 *     before it is not open yet).
 * - on every `room_join` → `hint_list { puzzleId, hints }`: the opened hints of the current puzzle.
 *
 * Each opening is the room's single `manual_hint`/`auto_hint` event for that puzzle and level, with the
 * player, the puzzle, the level and the clock time (unique index, migration 0007).
 *
 * For other modules:
 * - `roomHintCount(db, roomId)` → `{ manual, auto, total }`: hints the room opened in the whole game
 *   (end screen, #13).
 * - `openHint({ db, clock, hub }, { roomId, puzzle, level, source, playerId })`: opens a hint and pushes
 *   `hint_opened` to the room; the automatic hint (#8) calls it with `source: "auto"`, `level: 1`,
 *   `playerId: null`. Returns the `OpenOutcome`. Does not touch the room (callers that are player
 *   actions do that first).
 * - Hint rates (#8): the `events` rows of type `manual_hint` / `auto_hint` (`hint_level` 1-3, `created_at`).
 */
export const hintsModule: ModuleFactory = ({ db, clock, hub }) => ({
  name: "hints",
  routes: [],
  ws: {
    async hint_request(conn, message) {
      const { roomId, playerId } = requireRoomMember(conn);
      const { puzzleId, level } = parseHintRequest(message);
      await touchRoom(db, clock, roomId);
      const puzzle = await currentPuzzle(db, roomId);
      if (!puzzle || puzzle.id !== puzzleId) throw new AppError(409, "puzzle_not_current");

      const outcome = await openHint({ db, clock, hub }, { roomId, puzzle, level, source: "manual", playerId });
      if (outcome.kind === "already_open") conn.send(await hintListFrame(db, roomId, puzzle));
      else if (outcome.kind === "locked") throw new AppError(409, "hint_locked");
      else if (outcome.kind === "not_current") throw new AppError(409, "puzzle_not_current");
    },
  },
  async onRoomJoin(conn, { roomId }) {
    conn.send(await hintListFrame(db, roomId, await currentPuzzle(db, roomId)));
  },
});

/**
 * Opens hint `level` of `puzzle` in the room and, when this call opened it, pushes `hint_opened` to
 * everyone in the room. Idempotent and race-safe (see `recordOpening`).
 */
export async function openHint(
  deps: { db: pg.Pool; clock: Clock; hub: Hub },
  input: { roomId: string; puzzle: Puzzle; level: HintLevel; source: HintSource; playerId: string | null },
): Promise<OpenOutcome> {
  const { roomId, puzzle, level, source, playerId } = input;
  const outcome = await recordOpening(deps.db, { roomId, puzzleId: puzzle.id, level, source, playerId, at: deps.clock.now() });
  if (outcome.kind === "opened") {
    const frame: HintOpenedFrame = { type: "hint_opened", hint: toOpenedHint(outcome.opening, puzzle) };
    publishToRoom(deps.hub, roomId, frame);
  }
  return outcome;
}

/** How many hints the room opened in the whole game: by players, automatically, and both. */
export async function roomHintCount(db: pg.Pool, roomId: string): Promise<{ manual: number; auto: number; total: number }> {
  return countHints(db, roomId);
}

async function hintListFrame(db: pg.Pool, roomId: string, puzzle: Puzzle | undefined): Promise<HintListFrame> {
  if (!puzzle) return { type: "hint_list", puzzleId: null, hints: [] };
  const hints = (await openedHints(db, roomId, puzzle.id)).map((o) => toOpenedHint(o, puzzle));
  return { type: "hint_list", puzzleId: puzzle.id, hints };
}

/** What the room sees of an opened hint. Only call it for a hint that is open. */
function toOpenedHint(opening: HintOpening, puzzle: Puzzle): OpenedHint {
  return {
    puzzleId: opening.puzzleId,
    level: opening.level,
    text: puzzle.hints[opening.level - 1]!,
    source: opening.source,
    openedBy: opening.playerId && opening.nickname !== null ? { id: opening.playerId, nickname: opening.nickname } : null,
    openedAt: opening.openedAt.toISOString(),
  };
}

function parseHintRequest(message: WsMessage): { puzzleId: string; level: HintLevel } {
  const { puzzleId, level } = message;
  if (typeof puzzleId !== "string" || !UUID_PATTERN.test(puzzleId)) throw new AppError(400, "bad_request");
  if (!HINT_LEVELS.includes(level as HintLevel)) throw new AppError(400, "bad_request");
  return { puzzleId, level: level as HintLevel };
}
