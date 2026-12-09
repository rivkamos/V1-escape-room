import { AppError } from "../../errors";
import { ADMIN_LIMITS, type AdminPuzzleInput } from "../../../shared/admin";
import { PUZZLE_TYPES, type PuzzleType } from "../../../shared/puzzles";
import { implementedTypes, puzzleType } from "../puzzles/types";

/**
 * Checks a puzzle the editor saves. Shared fields → `invalid_puzzle`; the type-specific data →
 * `invalid_puzzle_content` / `invalid_accepted_answers` (see `checkTypeData`).
 */
export function parsePuzzleInput(body: unknown): AdminPuzzleInput {
  if (!isObject(body)) throw invalid();
  const {
    zone,
    order,
    type,
    title,
    prompt,
    content,
    acceptedAnswers,
    hints,
    estimatedSeconds,
    explanation,
    sources,
    isExitPuzzle,
  } = body;
  const L = ADMIN_LIMITS;
  if (!isInt(zone) || zone < L.zoneMin || zone > L.zoneMax) throw invalid();
  if (!isInt(order) || order < 0 || order > L.orderMax) throw invalid();
  if (typeof type !== "string" || !(PUZZLE_TYPES as readonly string[]).includes(type)) throw invalid();
  if (!isText(title, L.titleMax) || title.trim() === "") throw invalid();
  if (!isText(prompt, L.longTextMax) || prompt.trim() === "") throw invalid();
  if (!Array.isArray(hints) || hints.length !== 3 || !hints.every((h) => isText(h, L.longTextMax))) throw invalid();
  if (!isInt(estimatedSeconds) || estimatedSeconds < 1 || estimatedSeconds > L.estimatedSecondsMax) throw invalid();
  if (!isText(explanation, L.longTextMax) || !isText(sources, L.longTextMax)) throw invalid();
  if (typeof isExitPuzzle !== "boolean") throw invalid();
  const typed = type as PuzzleType;
  checkTypeData(typed, content, acceptedAnswers);
  return {
    zone,
    order,
    type: typed,
    title,
    prompt,
    content: content as Record<string, unknown>,
    acceptedAnswers,
    hints: hints as [string, string, string],
    estimatedSeconds,
    explanation,
    sources,
    isExitPuzzle,
  };
}

/**
 * The type-specific data: `content` is a JSON object, then the type's own `validate` (see
 * PuzzleTypeDefinition) decides. A type without one (or not built yet) needs answers that are
 * present: not null, not an empty array, string or object.
 */
export function checkTypeData(type: PuzzleType, content: unknown, acceptedAnswers: unknown): void {
  if (!isObject(content)) throw new AppError(400, "invalid_puzzle_content");
  if (acceptedAnswers === undefined || isEmpty(acceptedAnswers)) throw new AppError(400, "invalid_accepted_answers");
  const tooMany = Array.isArray(acceptedAnswers) && acceptedAnswers.length > ADMIN_LIMITS.acceptedAnswersMax;
  if (tooMany || JSON.stringify(acceptedAnswers).length > 20_000) throw new AppError(400, "invalid_accepted_answers");
  if (implementedTypes.includes(type)) puzzleType(type).validate?.({ content, acceptedAnswers });
}

/** Whether every hint has text: required before a puzzle is approved. */
export function hasAllHints(hints: readonly string[]): boolean {
  return hints.length === 3 && hints.every((h) => h.trim() !== "");
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function invalid(): AppError {
  return new AppError(400, "invalid_puzzle");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && [...value].length <= max;
}

function isEmpty(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (isObject(value)) return Object.keys(value).length === 0;
  return false;
}
