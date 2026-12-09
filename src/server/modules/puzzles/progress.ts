import type pg from "pg";
import type { ProgressView, SolveView } from "../../../shared/puzzles";
import { pinCurrentPuzzle, roomPosition, roomSolves, type Solve } from "../rooms";
import type { Puzzle } from "./puzzle";
import { gameOrder, playablePuzzle, puzzlesById } from "./repo";

/** How often `currentPuzzle` retries when the room moved on while it was pinning a puzzle. */
const PIN_ATTEMPTS = 3;

/**
 * The puzzle the room is on. That is the puzzle the room is pinned to (`rooms.current_puzzle_id`) while
 * it is still in the game. Otherwise (a fresh room, or its puzzle was unapproved) it is the first
 * puzzle in game order the room has not solved, which is then pinned, so approving or reordering
 * other puzzles does not move the room. Undefined when no unsolved puzzle is loaded or the room finished.
 */
export async function resolveCurrentPuzzle(db: pg.Pool, roomId: string): Promise<Puzzle | undefined> {
  for (let attempt = 1; ; attempt++) {
    const position = await roomPosition(db, roomId);
    if (position.finished) return undefined;
    if (position.currentPuzzleId) {
      const pinned = await playablePuzzle(db, position.currentPuzzleId);
      if (pinned) return pinned;
    }
    const solved = new Set((await roomSolves(db, roomId)).map((s) => s.puzzleId));
    const nextId = (await gameOrder(db)).find((id) => !solved.has(id));
    if (!nextId) return undefined;
    // Another answer or join may have moved the room meanwhile: then look again.
    const pinnedNow = await pinCurrentPuzzle(db, roomId, position.currentPuzzleId, nextId);
    if (pinnedNow || attempt >= PIN_ATTEMPTS) return playablePuzzle(db, nextId);
  }
}

/** Everything the room has solved, who solved it and when, with the explanations it unlocked. */
export async function roomProgress(db: pg.Pool, roomId: string): Promise<ProgressView> {
  const [solves, order, position] = await Promise.all([roomSolves(db, roomId), gameOrder(db), roomPosition(db, roomId)]);
  const puzzles = await puzzlesById(
    db,
    solves.map((s) => s.puzzleId),
  );
  const solved = solves.flatMap((s) => {
    const puzzle = puzzles.get(s.puzzleId);
    return puzzle ? [toSolveView(s, puzzle)] : [];
  });
  return {
    solved,
    total: new Set([...order, ...solved.map((s) => s.puzzleId)]).size,
    finished: position.finished,
  };
}

/** What the room sees of a solve: the solver, and the explanation it unlocked. */
export function toSolveView(solve: Solve, puzzle: Puzzle): SolveView {
  return {
    puzzleId: puzzle.id,
    zone: puzzle.zone,
    order: puzzle.order,
    title: puzzle.title,
    solvedBy: { id: solve.playerId ?? "", nickname: solve.nickname ?? "" },
    solvedAt: solve.solvedAt.toISOString(),
    explanation: puzzle.explanation,
    sources: puzzle.sources,
  };
}
