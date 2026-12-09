-- Issue #5: shared progression.
--
-- The room's current puzzle is a stable reference to a puzzle, no longer an offset into the approved
-- puzzles, so approving, unapproving or reordering puzzles mid-game does not shift a live room.
-- NULL until the room first shows a puzzle, and again once the room has solved every puzzle.
ALTER TABLE rooms ADD COLUMN current_puzzle_id uuid REFERENCES puzzles(id) ON DELETE SET NULL;
ALTER TABLE rooms DROP COLUMN current_puzzle_index;

-- A puzzle is solved once per room: its single `correct_answer` event names the solver and the time.
-- Before this migration a correct answer did not advance the room, so a room may hold several
-- correct answers to one puzzle: keep only the first.
DELETE FROM events e
USING events first
WHERE e.type = 'correct_answer' AND first.type = 'correct_answer'
  AND e.room_id = first.room_id AND e.puzzle_id = first.puzzle_id
  AND (first.created_at, first.id) < (e.created_at, e.id);
CREATE UNIQUE INDEX events_one_solve_per_puzzle_idx ON events (room_id, puzzle_id) WHERE type = 'correct_answer';
