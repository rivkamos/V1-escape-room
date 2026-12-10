import { AppError } from "../../errors";
import type { ApiRequest, ApiResponse, ModuleFactory } from "../../module";
import type { AdminPuzzle } from "../../../shared/admin";
import { createAdminAuth } from "./auth";
import { loadDrafts } from "./drafts";
import { approvePuzzle, findPuzzle, insertPuzzle, listPuzzles, setStatus, updatePuzzle } from "./repo";
import { checkTypeData, hasAllHints, isUuid, parsePuzzleInput } from "./validate";

/** Admin login for other modules' admin-only routes (e.g. `GET /api/admin/stats`, #8): `createAdminAuth(config, clock).require(req)`. */
export { createAdminAuth, type AdminAuth } from "./auth";

/**
 * Admin screen API (`/admin` page): content editing behind ADMIN_PASSWORD, no accounts.
 *
 * - `POST /api/admin/login { password }` → `{ token, expiresAt }` (12 hours). Errors: `admin_wrong_password`
 *   (401), `admin_disabled` (403, no ADMIN_PASSWORD: development).
 * Every other route needs `Authorization: Bearer <token>`, else `admin_unauthorized` (401):
 * - `GET /api/admin/session` → `{ expiresAt }`: is the token still good.
 * - `GET /api/admin/puzzles` → `{ puzzles: AdminPuzzle[] }`, every status, by zone and order.
 * - `GET /api/admin/puzzles/:id` → `{ puzzle }`.
 * - `POST /api/admin/puzzles` (AdminPuzzleInput) → 201 `{ puzzle }`, a draft.
 * - `PUT /api/admin/puzzles/:id` (AdminPuzzleInput) → `{ puzzle }`, back to draft (even if it was approved).
 * - `POST /api/admin/puzzles/:id/approve` → `{ puzzle }`: loads it into the game. Re-checks the stored
 *   data (`invalid_accepted_answers`, ...) and needs all three hints (`puzzle_hints_missing`).
 *   The route has one exit puzzle (issue #13): approving an exit puzzle while another one is approved
 *   fails with `exit_puzzle_taken` (409).
 * - `POST /api/admin/puzzles/:id/reject` → `{ puzzle }`: takes it out of the game.
 * - `POST /api/admin/drafts` → `DraftsLoadResult`: loads the content puzzles (content/drafts.json, issue #19)
 *   approved, as the server also does on startup (`config.seedContent`). Idempotent: a puzzle loaded
 *   before is left as it is (edited, approved or rejected).
 * Save errors: `invalid_puzzle` (shared fields), `invalid_puzzle_content`, `invalid_accepted_answers`;
 * unknown id: `puzzle_not_found`. Wire types: src/shared/admin.ts.
 *
 * These responses carry accepted answers and hints: they are for the admin only. Players see
 * puzzles through the puzzles module, which shows approved puzzles only and never their answers.
 */
export const adminModule: ModuleFactory = ({ db, clock, config }) => {
  const auth = createAdminAuth(config, clock);

  /** A route that needs a logged-in admin. */
  const guarded =
    (handler: (req: ApiRequest) => Promise<ApiResponse>) =>
    (req: ApiRequest): Promise<ApiResponse> => {
      auth.require(req);
      return handler(req);
    };

  const found = (puzzle: AdminPuzzle | undefined): ApiResponse => {
    if (!puzzle) throw new AppError(404, "puzzle_not_found");
    return { body: { puzzle } };
  };

  /** The `:id` of the route; a malformed one is simply not found. */
  const puzzleId = (req: ApiRequest): string => {
    const id = req.params.id!;
    if (!isUuid(id)) throw new AppError(404, "puzzle_not_found");
    return id;
  };

  return {
    name: "admin",
    // The content puzzles play approved from the first run, with no manual approval (owner's decision).
    async start() {
      if (!config.seedContent) return;
      const { added } = await loadDrafts(db, clock.now());
      if (added > 0) console.log(`Loaded ${added} content puzzles (content/drafts.json), approved`);
    },
    routes: [
      {
        method: "POST",
        path: "/api/admin/login",
        handler: (req) => ({ body: auth.login(req.body) }),
      },
      {
        method: "GET",
        path: "/api/admin/session",
        handler: (req) => ({ body: auth.require(req) }),
      },
      {
        method: "GET",
        path: "/api/admin/puzzles",
        handler: guarded(async () => ({ body: { puzzles: await listPuzzles(db) } })),
      },
      {
        method: "GET",
        path: "/api/admin/puzzles/:id",
        handler: guarded(async (req) => found(await findPuzzle(db, puzzleId(req)))),
      },
      {
        method: "POST",
        path: "/api/admin/puzzles",
        handler: guarded(async (req) => {
          const puzzle = await insertPuzzle(db, parsePuzzleInput(req.body), clock.now());
          return { status: 201, body: { puzzle } };
        }),
      },
      {
        method: "PUT",
        path: "/api/admin/puzzles/:id",
        handler: guarded(async (req) => {
          const id = puzzleId(req);
          return found(await updatePuzzle(db, id, parsePuzzleInput(req.body), clock.now()));
        }),
      },
      {
        method: "POST",
        path: "/api/admin/puzzles/:id/approve",
        handler: guarded(async (req) => {
          const approved = await approvePuzzle(
            db,
            puzzleId(req),
            (puzzle) => {
              checkTypeData(puzzle.type, puzzle.content, puzzle.acceptedAnswers);
              if (!hasAllHints(puzzle.hints)) throw new AppError(400, "puzzle_hints_missing");
            },
            clock.now(),
          ).catch(refuseSecondExit);
          return found(approved);
        }),
      },
      {
        method: "POST",
        path: "/api/admin/puzzles/:id/reject",
        handler: guarded(async (req) => found(await setStatus(db, puzzleId(req), "rejected", clock.now()))),
      },
      {
        method: "POST",
        path: "/api/admin/drafts",
        handler: guarded(async () => ({ body: await loadDrafts(db, clock.now()) })),
      },
    ],
  };
};

/** The database refuses a second approved exit puzzle (unique index, migration 0009): say so. */
function refuseSecondExit(err: unknown): never {
  const { code, constraint } = err as { code?: string; constraint?: string };
  if (code === "23505" && constraint === "puzzles_one_approved_exit_idx") throw new AppError(409, "exit_puzzle_taken");
  throw err;
}
