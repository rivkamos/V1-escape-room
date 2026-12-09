-- Issue #2: a stable join order for the player list. joined_at alone ties when players join in the same instant.
ALTER TABLE players ADD COLUMN join_order bigint GENERATED ALWAYS AS IDENTITY;
CREATE INDEX players_room_join_order_idx ON players (room_id, join_order);
