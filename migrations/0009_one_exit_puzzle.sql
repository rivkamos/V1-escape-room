-- Issue #13: the fixed route ends with ONE exit puzzle (it sorts last in the game order and solving it
-- closes the game). At most one puzzle may be an approved exit puzzle at a time; approving a second
-- one fails (`exit_puzzle_taken`). Drafts and rejected puzzles may carry the flag freely.
-- Should a database already hold several approved exit puzzles, keep the first in route order
-- approved and send the others back to draft for the owner to decide.
UPDATE puzzles p SET status = 'draft'
WHERE p.status = 'approved' AND p.is_exit_puzzle
  AND EXISTS (
    SELECT 1 FROM puzzles first
    WHERE first.status = 'approved' AND first.is_exit_puzzle
      AND (first.zone, first.sort_order, first.created_at, first.id) < (p.zone, p.sort_order, p.created_at, p.id));
CREATE UNIQUE INDEX puzzles_one_approved_exit_idx ON puzzles ((true)) WHERE status = 'approved' AND is_exit_puzzle;
