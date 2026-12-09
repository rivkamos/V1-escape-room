/**
 * Wire types of the admin screen (`/api/admin/*`), shared by server and browser.
 *
 * Unlike src/shared/puzzles.ts, these carry server-only fields (accepted answers, hints): they go
 * to a logged-in admin only, never to players.
 */
import type { PuzzleType } from "./puzzles";

export type PuzzleStatus = "draft" | "approved" | "rejected";

/** Limits the server checks on save (the editor checks them too). */
export const ADMIN_LIMITS = {
  zoneMin: 1,
  zoneMax: 5,
  orderMax: 1000,
  titleMax: 200,
  /** prompt, each hint, explanation, sources */
  longTextMax: 4000,
  estimatedSecondsMax: 3 * 60 * 60,
  acceptedAnswersMax: 50,
} as const;

/** What the editor saves (`POST /api/admin/puzzles`, `PUT /api/admin/puzzles/:id`). */
export interface AdminPuzzleInput {
  /** 1-5 (see ZONE_IDS). */
  zone: number;
  /** Position within the zone: an integer, 0 or more. */
  order: number;
  type: PuzzleType;
  title: string;
  prompt: string;
  /** Type-specific display data, a JSON object (`text`: `{}`). */
  content: Record<string, unknown>;
  /** Type-specific (`text`: an array of accepted spellings). */
  acceptedAnswers: unknown;
  /** Small, big, full solution. May be blank in a draft; all three are needed to approve. */
  hints: [string, string, string];
  estimatedSeconds: number;
  explanation: string;
  sources: string;
  isExitPuzzle: boolean;
}

/** A puzzle as the admin sees it. */
export interface AdminPuzzle extends AdminPuzzleInput {
  id: string;
  status: PuzzleStatus;
  /** Whether the server can show this puzzle's type yet; an approved puzzle of another type does not load. */
  playable: boolean;
  /** ISO time of the last save or status change. */
  updatedAt: string;
}

/** `POST /api/admin/login { password }` → 200. Send the token as `Authorization: Bearer <token>`. */
export interface AdminLoginResult {
  token: string;
  /** ISO time after which the token is refused (log in again). */
  expiresAt: string;
}

/** `POST /api/admin/drafts` → 200: how many content drafts (content/drafts.json) were added now, and how many were there already. */
export interface DraftsLoadResult {
  added: number;
  alreadyLoaded: number;
}
