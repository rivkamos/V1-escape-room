-- Issue #6: the shared 45-minute clock starts at rooms.game_started_at, set by `room_start` (or by the
-- first solve). Nothing wrote that column before, so a room already under way, or finished, would
-- show the start panel again or a total time of zero: give it the time of its first solve, else its
-- creation. Rooms that have not solved anything keep NULL and start with the button.
UPDATE rooms r
SET game_started_at = COALESCE(
  (SELECT min(e.created_at) FROM events e WHERE e.room_id = r.id AND e.type = 'correct_answer'),
  r.created_at)
WHERE r.game_started_at IS NULL
  AND (r.finished_at IS NOT NULL
    OR EXISTS (SELECT 1 FROM events e WHERE e.room_id = r.id AND e.type = 'correct_answer'));
