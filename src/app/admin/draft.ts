import { ADMIN_LIMITS, type AdminPuzzle, type AdminPuzzleInput } from "../../shared/admin";
import type { PuzzleType } from "../../shared/puzzles";
import { texts } from "../../texts";

/**
 * The editor's form state: every field as the admin types it. `toInput` checks it and turns it
 * into what the server saves; the server checks everything again.
 */
export interface Draft {
  zone: string;
  order: string;
  type: PuzzleType;
  title: string;
  prompt: string;
  /**
   * Line editors, one entry per line: accepted spellings (text), codes (interactive), correct
   * options (choice), or the items in the correct order (order).
   */
  answersText: string;
  /** Choice puzzles: the options shown, one per line. */
  optionsText: string;
  /** Other types: accepted answers as JSON. */
  answersJson: string;
  /** Type-specific display data as JSON (an object). */
  contentJson: string;
  hintSmall: string;
  hintBig: string;
  hintSolution: string;
  minutes: string;
  explanation: string;
  sources: string;
  isExitPuzzle: boolean;
}

export type DraftField = Exclude<keyof Draft, "isExitPuzzle">;

/**
 * Types edited line by line (see `Draft.answersText`); their type data is built from the lines.
 * The others (image_click: regions with coordinates) are edited as JSON.
 */
export function hasOwnEditor(type: PuzzleType): boolean {
  return type !== "image_click";
}

export function emptyDraft(): Draft {
  return {
    zone: "1",
    order: "1",
    type: "text",
    title: "",
    prompt: "",
    answersText: "",
    optionsText: "",
    answersJson: "[]",
    contentJson: "{}",
    hintSmall: "",
    hintBig: "",
    hintSolution: "",
    minutes: "5",
    explanation: "",
    sources: "",
    isExitPuzzle: false,
  };
}

export function toDraft(puzzle: AdminPuzzle): Draft {
  const lines = stringArray(puzzle.acceptedAnswers);
  const options = stringArray((puzzle.content as { options?: unknown }).options);
  return {
    zone: String(puzzle.zone),
    order: String(puzzle.order),
    type: puzzle.type,
    title: puzzle.title,
    prompt: puzzle.prompt,
    answersText: lines ? lines.join("\n") : "",
    optionsText: options ? options.join("\n") : "",
    answersJson: JSON.stringify(puzzle.acceptedAnswers, null, 2),
    contentJson: JSON.stringify(puzzle.content, null, 2),
    hintSmall: puzzle.hints[0],
    hintBig: puzzle.hints[1],
    hintSolution: puzzle.hints[2],
    minutes: String(Math.round((puzzle.estimatedSeconds / 60) * 100) / 100),
    explanation: puzzle.explanation,
    sources: puzzle.sources,
    isExitPuzzle: puzzle.isExitPuzzle,
  };
}

/** Switches the type, carrying the accepted answers over between the line editor and JSON. */
export function withType(draft: Draft, type: PuzzleType): Draft {
  if (hasOwnEditor(type) === hasOwnEditor(draft.type)) return { ...draft, type };
  if (hasOwnEditor(type)) {
    const lines = stringArray(tryJson(draft.answersJson));
    return { ...draft, type, answersText: lines ? lines.join("\n") : draft.answersText };
  }
  return { ...draft, type, answersJson: JSON.stringify(answerLines(draft.answersText), null, 2) };
}

export type DraftResult =
  { ok: true; input: AdminPuzzleInput } | { ok: false; errors: Partial<Record<DraftField, string>> };

export function toInput(draft: Draft): DraftResult {
  const e = texts.admin.errors;
  const errors: Partial<Record<DraftField, string>> = {};
  const L = ADMIN_LIMITS;

  const order = integer(draft.order);
  if (order === undefined || order < 0 || order > L.orderMax) errors.order = e.number;
  for (const field of LONG_TEXT_FIELDS) {
    if ([...draft[field].trim()].length > (field === "title" ? L.titleMax : L.longTextMax)) errors[field] = e.tooLong;
  }
  if (draft.title.trim() === "") errors.title = e.required;
  if (draft.prompt.trim() === "") errors.prompt = e.required;
  const minutes = Number(draft.minutes.trim());
  const seconds = Math.round(minutes * 60);
  if (draft.minutes.trim() === "" || !Number.isFinite(minutes) || seconds < 6 || seconds > L.estimatedSecondsMax) {
    errors.minutes = e.minutes;
  }

  // A line-edited type builds its type data from the lines (text and the safe have none).
  const lines = answerLines(draft.answersText);
  const content =
    draft.type === "choice"
      ? { options: answerLines(draft.optionsText) }
      : draft.type === "order"
        ? { items: lines }
        : hasOwnEditor(draft.type)
          ? {}
          : tryJson(draft.contentJson);
  if (draft.type === "choice" && answerLines(draft.optionsText).length === 0) errors.optionsText = e.answers;
  if (content === INVALID) errors.contentJson = e.json;
  else if (typeof content !== "object" || content === null || Array.isArray(content)) errors.contentJson = e.jsonObject;

  let acceptedAnswers: unknown;
  if (hasOwnEditor(draft.type)) {
    acceptedAnswers = lines;
    if (lines.length === 0) errors.answersText = e.answers;
    else if (lines.length > L.acceptedAnswersMax) errors.answersText = e.tooManyAnswers;
  } else {
    acceptedAnswers = tryJson(draft.answersJson);
    if (acceptedAnswers === INVALID) errors.answersJson = e.json;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    input: {
      zone: Number(draft.zone),
      order: order!,
      type: draft.type,
      title: draft.title.trim(),
      prompt: draft.prompt.trim(),
      content: content as Record<string, unknown>,
      acceptedAnswers,
      hints: [draft.hintSmall.trim(), draft.hintBig.trim(), draft.hintSolution.trim()],
      estimatedSeconds: seconds,
      explanation: draft.explanation.trim(),
      sources: draft.sources.trim(),
      isExitPuzzle: draft.isExitPuzzle,
    },
  };
}

/** The first hint left blank (all three are needed to approve), or undefined. */
export function firstMissingHint(draft: Draft): DraftField | undefined {
  return HINT_FIELDS.find((field) => draft[field].trim() === "");
}

const HINT_FIELDS = ["hintSmall", "hintBig", "hintSolution"] as const;

const LONG_TEXT_FIELDS = ["title", "prompt", ...HINT_FIELDS, "explanation", "sources"] as const;

function answerLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function integer(text: string): number | undefined {
  return /^\s*\d+\s*$/.test(text) ? Number(text) : undefined;
}

const INVALID = Symbol("invalid JSON");

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return INVALID;
  }
}

/** A list of strings (numbers count as text, as the server reads them), or undefined. */
function stringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((v) => typeof v === "string" || typeof v === "number")
    ? value.map(String)
    : undefined;
}
