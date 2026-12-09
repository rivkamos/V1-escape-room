-- Issue #7: hints.
--
-- A room opens each hint level of a puzzle once: its single hint event (`manual_hint` when a player
-- asked for it, `auto_hint` when the server opened it) names who opened it and when. The unique index
-- makes opening race-safe and idempotent. Keep only the first opening of any duplicate.
DELETE FROM events e
USING events first
WHERE e.type IN ('manual_hint', 'auto_hint') AND first.type IN ('manual_hint', 'auto_hint')
  AND e.room_id = first.room_id AND e.puzzle_id = first.puzzle_id AND e.hint_level = first.hint_level
  AND (first.created_at, first.id) < (e.created_at, e.id);
CREATE UNIQUE INDEX events_one_hint_per_level_idx ON events (room_id, puzzle_id, hint_level)
  WHERE type IN ('manual_hint', 'auto_hint');
