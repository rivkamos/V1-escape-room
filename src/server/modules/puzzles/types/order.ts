import type { PuzzleTypeDefinition } from ".";
import { AppError } from "../../../errors";
import { basePublicView } from "../puzzle";
import { strings } from "./strings";

/**
 * Ordering (drag to the right order): chronology or matching.
 * - `content`: unused.
 * - `accepted_answers`: every item, as a string array in the correct order. It is the only place
 *   the items are stored, so the public view cannot drift from the answer.
 * - answer: every item, each exactly once, in the player's order (else `bad_request`).
 *
 * The view shows the items shuffled, and the shuffle does not depend on the correct order: the items
 * are sorted first, then shuffled with a seed taken from the puzzle id. So players see the same order
 * in every room and tab, and that order tells them nothing about the answer. It is never the sorted
 * order either, which is often the answer itself (years, numbers).
 */
export const orderPuzzle: PuzzleTypeDefinition = {
  toPublicView(puzzle) {
    return { ...basePublicView(puzzle), type: "order", items: shuffled(strings(puzzle.acceptedAnswers), puzzle.id) };
  },
  check(puzzle, answer) {
    const correct = strings(puzzle.acceptedAnswers);
    if (!Array.isArray(answer) || !isPermutationOf(answer, correct)) throw new AppError(400, "bad_request");
    return answer.every((item, i) => item === correct[i]);
  },
};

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

/** `items` sorted, then shuffled (Fisher-Yates) by a generator seeded from `seed`; never left sorted. */
function shuffled(items: string[], seed: string): string[] {
  const sorted = [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const result = [...sorted];
  const random = mulberry32(fnv1a(seed));
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  if (result.length > 1 && result.every((item, i) => item === sorted[i])) result.push(result.shift()!);
  return result;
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
