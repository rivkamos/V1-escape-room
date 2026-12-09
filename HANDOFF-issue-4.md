# Handoff: issue #4 (puzzles as data, answer normalisation, first typing puzzle)

Branch `issue-4-puzzles`, worktree `C:/Users/hitmachut/Downloads/v1-worktrees/issue-4`. Work stopped at a safe point because the manager asked.

## Acceptance criteria

| Criterion | Status |
| --- | --- |
| A puzzle is defined as data and can change without a code change | Done. It uses the existing `puzzles` table, so no migration was needed. Test: `current-puzzle.test.ts` (an edited prompt shows on the next join). |
| A puzzle that is not approved does not load | Done. Drafts and rejected puzzles are skipped. Test: `current-puzzle.test.ts`. |
| Normalisation of niqqud, final letters, ktiv haser/male, spaces and geresh/gershayim | Done. 16 tests in `answer-normalization.test.ts`, run through WS. Ktiv male/haser was reworked after the code review (see below). |
| Server responses contain no correct answers (automated test) | Done. Test: `secrecy.test.ts`. It now records every HTTP body and every WS frame, including those read with `next(type)`. |
| Immediate correct/wrong feedback in the client | Done. `puzzle_answer_result` goes to the sender's tabs only. The client shows the feedback and plays `play("correct")` / `play("wrong")`. Not checked by hand in a browser: there was no `.env` or `DATABASE_URL` for a dev server. |
| Events are recorded in the database | Done. A `correct_answer` or `wrong_attempt` event is written with room, player, puzzle and clock time. Test: `answer-events.test.ts`. |

## Status at stop

- `npm run typecheck`: passes.
- `npm run lint`: passes.
- `PG_TEST_PORT=54304 npm test`: 15 files and 96 tests pass, none fail.
- `npm run build`: passed on the first commit (9d8c9df). I did not re-run it after the review fixes.

## Code review

The review ran against `main`, with a Standards agent and a Spec agent. Fixes are partly done:

- Fixed: normalisation false positives (בית=בת, יום=ים, שור=שר, מי=מ, and "בית יעקב"="בת עקב"). Ktiv male/haser now applies word by word. ו and י are dropped only when at least 3 letters remain, and never as a word's first letter. Answers also match on a spelling key with all spaces removed. A short word's other spelling (דוד/דויד) must be listed as an accepted answer. Tests were added first (red), then the fix (green).
- Fixed: the secrecy test missed frames read with `next(type)`.
- Fixed: the test fixture now uses the shared `PuzzleType` instead of a copied union.
- Fixed: `AnswerFeedback` moved to `src/client/use-puzzle.ts`, so the client no longer imports from `src/app`.

## What is left, in order

1. Optional: in `src/app/puzzles/puzzle-panel.tsx`, replace the nested ternary for the feedback text with `texts.puzzle[feedback]`. Also, `use-puzzle.ts` maps `correct ? "correct" : "wrong"` twice; that could be one mapping.
2. Re-run `npm run build`, then lint, typecheck and test, and commit without the `WIP:` prefix.
3. Delete this HANDOFF file before merging, if the team does not want it in `main`.

## Review findings deliberately not changed (decide or hand to #5)

- **Position by offset:** the current puzzle is the room's `rooms.current_puzzle_index`, used as an OFFSET into the approved puzzles of implemented types, ordered by zone, sort_order, created_at, id. Approving, unapproving or re-ordering puzzles while a game is running changes which puzzle a live room is on. #5 should consider storing a `current_puzzle_id` (migration `0003_*`, and update `health.test.ts`).
- **Edits in the rooms folder:** the puzzles work edits `rooms/service.ts` and `rooms/index.ts`, adding a small read-only `currentPuzzlePosition(db, roomId)` export, because rooms owns progression. It also edits one line of `rooms/realtime.test.ts` (`sarah.next()` → `sarah.next("room_updated")`), because `onRoomJoin` now sends `puzzle_current` after `room_state`. The #9 chat branch will need the same change when it adds `onRoomJoin`.
- **Table queries in tests:** `answer-events.test.ts` reads the `events` and `rooms.last_activity_at` tables. This is a documented exception: nothing reads them back over the API yet.
- **Room activity on malformed answers:** `touchRoom` runs for any `puzzle_answer` from a room member that has a valid puzzle id, including a malformed answer.

## API for later issues

- **Server registry**, in `src/server/modules/puzzles/types/index.ts`:
  - `PuzzleTypeDefinition { toPublicView(puzzle): PuzzleView; check(puzzle, answer: unknown): boolean }`. `check` throws `AppError(400, "bad_request")` on a malformed answer.
  - To add a type, write `types/<type>.ts`, register it in `registry`, add a view to the `PuzzleView` union in `src/shared/puzzles.ts`, and add a component to `components` in `src/app/puzzles/index.tsx`.
  - Approved puzzles of an unregistered type do not load.
  - DB type names are `text` (typing), `choice`, `order`, `image_click` and `interactive` (safe/dial). This is the existing CHECK constraint.
- **Module exports**, from `src/server/modules/puzzles`:
  - `currentPuzzle(db, roomId)`: returns the server `Puzzle` with answers, or undefined.
  - `toPublicView(puzzle)`
  - `publishCurrentPuzzle(db, hub, roomId)`: for #5, after the room advances.
- **WS frames:**
  - `puzzle_current { puzzle: PuzzleView | null }`: server to a connection on every join and rejoin, through `onRoomJoin`.
  - `puzzle_answer { puzzleId, answer }`: client to server.
  - `puzzle_answer_result { puzzleId, correct }`: to the sender's tabs only.
  - Errors: `not_in_room`, `bad_request`, `puzzle_not_current`.
  - A correct answer does not advance the room yet; that is #5.
- **Test fixture:** `seedPuzzle(server, fixture)` in `test/support/puzzles.ts`.
- **Normalisation:** `answerMatches(typed, accepted[])` in `src/server/answers/index.ts`.

## Gotchas

- The current puzzle is a separate `puzzle_current` frame, not a field of `RoomView` or `room_state`. This was chosen so that the rooms tests (`toEqual` on the room) and parallel branches do not break. Tests that call `ws.next()` with no type right after joining will now see `puzzle_current`.
- No migration was added. The schema already has every puzzle field. The health test still expects `0002_players_join_order`.
- Python is not installed on this machine. Use Node or sed for scripted edits.
- No servers or background processes are running.
