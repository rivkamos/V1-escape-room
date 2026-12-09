-- Issue #18: room backgrounds chosen in the admin screen, per zone and per puzzle.
-- Render's free plan has no lasting disk, so uploaded images live in Postgres (bytea).
-- A choice names either a built-in illustration (public/backgrounds/, by key, e.g. 'spain') or an
-- uploaded image. No choice: a zone shows its default illustration, a puzzle shows its zone's background.

-- The unused placeholders of 0001 are replaced by the tables below.
ALTER TABLE puzzles DROP COLUMN background_id;
DROP TABLE backgrounds;

CREATE TABLE background_images (
  id            uuid PRIMARY KEY,
  content_type  text NOT NULL CHECK (content_type IN ('image/webp', 'image/avif', 'image/png', 'image/jpeg', 'image/svg+xml')),
  data          bytea NOT NULL,
  byte_size     integer NOT NULL,
  created_at    timestamptz NOT NULL
);

CREATE TABLE zone_backgrounds (
  zone        smallint PRIMARY KEY CHECK (zone BETWEEN 1 AND 5),
  builtin     text,
  image_id    uuid REFERENCES background_images(id) ON DELETE CASCADE,
  updated_at  timestamptz NOT NULL,
  CHECK ((builtin IS NULL) <> (image_id IS NULL))
);

CREATE TABLE puzzle_backgrounds (
  puzzle_id   uuid PRIMARY KEY REFERENCES puzzles(id) ON DELETE CASCADE,
  builtin     text,
  image_id    uuid REFERENCES background_images(id) ON DELETE CASCADE,
  updated_at  timestamptz NOT NULL,
  CHECK ((builtin IS NULL) <> (image_id IS NULL))
);
