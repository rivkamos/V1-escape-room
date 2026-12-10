import type pg from "pg";
import drafts from "../../../../content/drafts.json";
import type { AdminPuzzleInput, DraftsLoadResult } from "../../../shared/admin";
import { inTransaction } from "../../db/transaction";
import { insertSeedPuzzle } from "./repo";
import { parsePuzzleInput } from "./validate";

/**
 * The content drafts Claude proposed (content/drafts.json, issue #19), each checked as the editor
 * checks a save. A draft that fails throws: that is a bug in the file, caught by drafts.test.ts.
 * Extra review fields in the file (`difficulty`, `verify`) are not stored.
 */
export function contentDrafts(): { seedKey: string; input: AdminPuzzleInput }[] {
  return drafts.puzzles.map((draft) => ({ seedKey: draft.seedKey, input: parsePuzzleInput(draft) }));
}

/**
 * Loads every content puzzle that is not in the database yet, approved (owner's decision: they play
 * without a manual approval; the admin screen can still edit, reject or re-approve them). Runs on
 * startup (`config.seedContent`) and from the admin button. Idempotent: a puzzle already loaded (by its
 * `seedKey`) is left as it is, whatever the owner did with it, so a rejected one is never re-approved.
 */
export async function loadDrafts(db: pg.Pool, at: Date): Promise<DraftsLoadResult> {
  const seeds = contentDrafts();
  const added = await inTransaction(db, async (client) => {
    let count = 0;
    for (const { seedKey, input } of seeds) {
      if (await insertSeedPuzzle(client, seedKey, input, at)) count++;
    }
    return count;
  });
  return { added, alreadyLoaded: seeds.length - added };
}
