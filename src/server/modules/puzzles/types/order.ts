import type { PuzzleTypeDefinition } from ".";
import { AppError } from "../../../errors";
import { basePublicView, type Puzzle } from "../puzzle";
import { strictStrings, strings } from "./strings";

/**
 * Ordering (drag to the right order): chronology or matching.
 * - `content`: `{ items: string[] }`, the items to order, in any order (the view shuffles them).
 * - `accepted_answers`: the same items as a string array, in the correct order.
 * - answer: every item of `content.items`, each exactly once, in the player's order (else `bad_request`).
 *
 * The view shows the items sorted, then shuffled with a seed taken from the puzzle id, so players see
 * the same order in every room and tab. The correct order plays no part in it except that the shown
 * order is never the correct one (when that can be avoided), and preferably not the sorted one either,
 * which is often the answer itself (years, numbers).
 */
export const orderPuzzle: PuzzleTypeDefinition = {
  toPublicView(puzzle) {
    return { ...basePublicView(puzzle), type: "order", items: shuffled(puzzle) };
  },
  check(puzzle, answer) {
    if (!Array.isArray(answer) || !isPermutationOf(answer, items(puzzle))) throw new AppError(400, "bad_request");
    const correct = strings(puzzle.acceptedAnswers);
    return answer.length === correct.length && answer.every((item, i) => item === correct[i]);
  },
  validate({ content, acceptedAnswers }) {
    // Admin screen: at least two different items, and the accepted order holds exactly those items.
    const shown = strictStrings(content.items);
    if (!shown || new Set(shown).size < 2) throw new AppError(400, "invalid_puzzle_content");
    const correct = strictStrings(acceptedAnswers);
    if (!correct || !isPermutationOf(correct, shown)) throw new AppError(400, "invalid_accepted_answers");
  },
};

function items(puzzle: Puzzle): string[] {
  const content = puzzle.content as { items?: unknown } | null;
  return strings(content?.items);
}

/** Whether `answer` holds exactly the strings of `items`, each as many times. */
function isPermutationOf(answer: unknown[], items: string[]): boolean {
  if (answer.length !== items.length || items.length === 0) return false;
  const remaining = [...items];
  for (const item of answer) {
    const at = typeof item === "string" ? remaining.indexOf(item) : -1;
    if (at === -1) return false;
    remaining.splice(at, 1);
  }
  return true;
}

/**
 * The items sorted, shuffled (Fisher-Yates) by a generator seeded from the puzzle id, then rotated
 * until the order is neither the correct one nor the sorted one; when every rotation is one of them
 * (two items), the first that is not the correct one.
 */
function shuffled(puzzle: Puzzle): string[] {
  const sorted = [...items(puzzle)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const correct = strings(puzzle.acceptedAnswers);
  const result = [...sorted];
  const random = mulberry32(fnv1a(puzzle.id));
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  const rotations = result.map((_, k) => [...result.slice(k), ...result.slice(0, k)]);
  return (
    rotations.find((order) => !sameOrder(order, correct) && !sameOrder(order, sorted)) ??
    rotations.find((order) => !sameOrder(order, correct)) ??
    result
  );
}

function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

/** 32-bit FNV-1a hash of a string. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** A small seeded generator of numbers in [0, 1). */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
