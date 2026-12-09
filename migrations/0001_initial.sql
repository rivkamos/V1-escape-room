-- Initial schema (issue #1).
-- Conventions:
--   * Domain timestamps have NO default: the server writes them from the injected Clock.
--   * Personal data is limited to players.nickname and players.browser_id (no names, emails, IPs).
--   * Correct answers live only in puzzles.accepted_answers and must never be sent to clients.

CREATE TABLE backgrounds (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone        smallint CHECK (zone BETWEEN 1 AND 5),
  url         text NOT NULL,
  description text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  created_at  timestamptz NOT NULL
);

CREATE TABLE puzzles (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone                 smallint NOT NULL CHECK (zone BETWEEN 1 AND 5),
  sort_order           integer NOT NULL,
  interaction_type     text NOT NULL CHECK (interaction_type IN ('text', 'choice', 'order', 'image_click', 'interactive')),
  title                text NOT NULL,
  prompt               text NOT NULL,
  -- Type-specific display data (choice options, items to order, hotspots, safe layout...). Safe to send to clients.
  content              jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Server-only. Never include in API/WebSocket responses.
  accepted_answers     jsonb NOT NULL DEFAULT '[]'::jsonb,
  hint_small           text NOT NULL DEFAULT '',
  hint_big             text NOT NULL DEFAULT '',
  hint_solution        text NOT NULL DEFAULT '',
  estimated_seconds    integer NOT NULL CHECK (estimated_seconds > 0),
  explanation          text NOT NULL DEFAULT '',
  sources              text NOT NULL DEFAULT '',
  is_exit_puzzle       boolean NOT NULL DEFAULT false,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  background_id        uuid REFERENCES backgrounds(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL
);
CREATE INDEX puzzles_status_order_idx ON puzzles (status, sort_order);

CREATE TABLE rooms (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                 text NOT NULL CHECK (char_length(code) BETWEEN 4 AND 5),
  status               text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'finished', 'closed')),
  current_puzzle_index integer NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL,
  game_started_at      timestamptz,
  current_puzzle_started_at timestamptz,
  finished_at          timestamptz,
  last_activity_at     timestamptz NOT NULL
);
-- A code is unique among rooms that are not closed (open or finished); closing a room frees its code.
CREATE UNIQUE INDEX rooms_active_code_idx ON rooms (code) WHERE status <> 'closed';

CREATE TABLE players (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  nickname    text NOT NULL,
  browser_id  text NOT NULL,
  joined_at   timestamptz NOT NULL,
  UNIQUE (room_id, nickname),
  UNIQUE (room_id, browser_id)
);

CREATE TABLE events (
  id          bigserial PRIMARY KEY,
  room_id     uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  player_id   uuid REFERENCES players(id) ON DELETE SET NULL,
  puzzle_id   uuid REFERENCES puzzles(id) ON DELETE SET NULL,
  type        text NOT NULL CHECK (type IN ('correct_answer', 'wrong_attempt', 'manual_hint', 'auto_hint')),
  hint_level  smallint CHECK (hint_level BETWEEN 1 AND 3),
  created_at  timestamptz NOT NULL
);
CREATE INDEX events_room_idx ON events (room_id, created_at);
CREATE INDEX events_puzzle_idx ON events (puzzle_id, type);

CREATE TABLE messages (
  id          bigserial PRIMARY KEY,
  room_id     uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  player_id   uuid REFERENCES players(id) ON DELETE SET NULL,
  text        text NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE INDEX messages_room_idx ON messages (room_id, created_at);

CREATE TABLE puzzle_stats (
  puzzle_id      uuid PRIMARY KEY REFERENCES puzzles(id) ON DELETE CASCADE,
  avg_seconds    double precision NOT NULL,
  games_counted  integer NOT NULL DEFAULT 0,
  hint_rate      double precision NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL
);
