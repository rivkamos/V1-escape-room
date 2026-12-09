import { randomUUID } from "node:crypto";
import type pg from "pg";
import {
  BACKGROUND_UPLOAD_TYPES,
  BUILTIN_BACKGROUNDS,
  CAVE_BACKGROUND,
  DEFAULT_ZONE_BACKGROUNDS,
  ZONE_IDS,
  type AdminBackgrounds,
  type BackgroundImage,
  type BackgroundUploadType,
  type BuiltinBackgroundId,
  type GameBackgrounds,
} from "../../../shared/backgrounds";
import { AppError } from "../../errors";

/** Where an uploaded image is served: plain ASCII segments, so image_click accepts it as a local image. */
export function uploadUrl(id: string, type: BackgroundUploadType): string {
  return `/api/backgrounds/files/${id}.${BACKGROUND_UPLOAD_TYPES[type]}`;
}

export function isBuiltin(id: string): id is BuiltinBackgroundId {
  return Object.hasOwn(BUILTIN_BACKGROUNDS, id);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (id: string) => UUID.test(id);

export async function insertImage(db: pg.Pool, type: BackgroundUploadType, data: Buffer, now: Date): Promise<string> {
  const id = randomUUID();
  await db.query(
    "INSERT INTO background_images (id, content_type, data, byte_size, created_at) VALUES ($1, $2, $3, $4, $5)",
    [id, type, data, data.length, now],
  );
  return id;
}

/**
 * Deletes an upload; zones and puzzles that chose it as their background go back to their default.
 * Refused (`background_in_use`, 409) while an image_click puzzle uses it as its picture, which has
 * no default to fall back on (its regions are drawn on that picture).
 */
export async function deleteImage(db: pg.Pool, id: string): Promise<void> {
  const image = await readImage(db, id);
  if (!image) throw new AppError(404, "background_not_found");
  const { rowCount: users } = await db.query("SELECT 1 FROM puzzles WHERE content->>'image' = $1 LIMIT 1", [
    uploadUrl(id.toLowerCase(), image.contentType),
  ]);
  if (users) throw new AppError(409, "background_in_use");
  await db.query("DELETE FROM background_images WHERE id = $1", [id]);
}

export async function readImage(
  db: pg.Pool,
  id: string,
): Promise<{ contentType: BackgroundUploadType; data: Buffer } | undefined> {
  if (!isUuid(id)) return undefined;
  const { rows } = await db.query<{ content_type: BackgroundUploadType; data: Buffer }>(
    "SELECT content_type, data FROM background_images WHERE id = $1",
    [id],
  );
  const row = rows[0];
  return row && { contentType: row.content_type, data: row.data };
}

/** A choice to store: a built-in key or an uploaded image's id (which must exist). */
type Choice = { builtin: BuiltinBackgroundId; imageId: null } | { builtin: null; imageId: string };

function parseChoice(image: string): Choice {
  if (isBuiltin(image)) return { builtin: image, imageId: null };
  if (isUuid(image)) return { builtin: null, imageId: image.toLowerCase() };
  throw new AppError(404, "background_not_found");
}

/** Sets (or with null clears) a zone's background. Zone is 1-5. */
export async function chooseForZone(db: pg.Pool, zone: number, image: string | null, now: Date): Promise<void> {
  if (image === null) {
    await db.query("DELETE FROM zone_backgrounds WHERE zone = $1", [zone]);
    return;
  }
  const choice = parseChoice(image);
  await upsertChoice(
    db,
    `INSERT INTO zone_backgrounds (zone, builtin, image_id, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (zone) DO UPDATE SET builtin = $2, image_id = $3, updated_at = $4`,
    [zone, choice.builtin, choice.imageId, now],
  );
}

/** Sets (or with null clears) a puzzle's own background. */
export async function chooseForPuzzle(db: pg.Pool, puzzleId: string, image: string | null, now: Date): Promise<void> {
  if (!isUuid(puzzleId)) throw new AppError(404, "puzzle_not_found");
  const { rowCount } = await db.query("SELECT 1 FROM puzzles WHERE id = $1", [puzzleId]);
  if (rowCount === 0) throw new AppError(404, "puzzle_not_found");
  if (image === null) {
    await db.query("DELETE FROM puzzle_backgrounds WHERE puzzle_id = $1", [puzzleId]);
    return;
  }
  const choice = parseChoice(image);
  await upsertChoice(
    db,
    `INSERT INTO puzzle_backgrounds (puzzle_id, builtin, image_id, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (puzzle_id) DO UPDATE SET builtin = $2, image_id = $3, updated_at = $4`,
    [puzzleId, choice.builtin, choice.imageId, now],
  );
}

/** Runs the upsert; an unknown image (or a puzzle deleted meanwhile) is a foreign-key violation. */
async function upsertChoice(db: pg.Pool, sql: string, params: unknown[]): Promise<void> {
  try {
    await db.query(sql, params);
  } catch (err) {
    if ((err as { code?: string }).code === "23503") {
      const constraint = (err as { constraint?: string }).constraint ?? "";
      throw new AppError(404, constraint.includes("puzzle_id") ? "puzzle_not_found" : "background_not_found");
    }
    throw err;
  }
}

interface ChoiceRow {
  key: string;
  builtin: BuiltinBackgroundId | null;
  image_id: string | null;
  content_type: BackgroundUploadType | null;
}

function choiceUrl(row: ChoiceRow): string {
  return row.builtin !== null ? BUILTIN_BACKGROUNDS[row.builtin] : uploadUrl(row.image_id!, row.content_type!);
}

const choiceId = (row: ChoiceRow): string => row.builtin ?? row.image_id!;

async function choices(db: pg.Pool): Promise<{ zones: Map<number, ChoiceRow>; puzzles: ChoiceRow[] }> {
  const { rows } = await db.query<ChoiceRow & { kind: "zone" | "puzzle" }>(
    `SELECT 'zone' AS kind, z.zone::text AS key, z.builtin, z.image_id, i.content_type
       FROM zone_backgrounds z LEFT JOIN background_images i ON i.id = z.image_id
     UNION ALL
     SELECT 'puzzle', p.puzzle_id::text, p.builtin, p.image_id, i.content_type
       FROM puzzle_backgrounds p LEFT JOIN background_images i ON i.id = p.image_id
     ORDER BY 1, 2`,
  );
  return {
    zones: new Map(rows.filter((r) => r.kind === "zone").map((r) => [Number(r.key), r])),
    puzzles: rows.filter((r) => r.kind === "puzzle"),
  };
}

/**
 * What players see: every zone's background and the puzzles that have their own. Puzzles of every
 * status are listed (only opaque ids), so approving a puzzle needs no push to show its background.
 */
export async function gameBackgrounds(db: pg.Pool): Promise<GameBackgrounds> {
  const { zones, puzzles } = await choices(db);
  return {
    cave: CAVE_BACKGROUND,
    zones: ZONE_IDS.map((id, i) => {
      const row = zones.get(i + 1);
      return { id, url: row ? choiceUrl(row) : DEFAULT_ZONE_BACKGROUNDS[id] };
    }),
    puzzles: Object.fromEntries(puzzles.map((row) => [row.key, choiceUrl(row)])),
  };
}

/** The admin's view: the library and every choice. */
export async function adminBackgrounds(db: pg.Pool): Promise<AdminBackgrounds> {
  const [{ zones, puzzles }, uploads] = await Promise.all([
    choices(db),
    db.query<{ id: string; content_type: BackgroundUploadType; byte_size: number; created_at: Date }>(
      "SELECT id, content_type, byte_size, created_at FROM background_images ORDER BY created_at DESC, id",
    ),
  ]);
  const builtins: BackgroundImage[] = Object.entries(BUILTIN_BACKGROUNDS).map(([id, url]) => ({ id, url, builtin: true }));
  return {
    images: [
      ...builtins,
      ...uploads.rows.map((r) => ({
        id: r.id,
        url: uploadUrl(r.id, r.content_type),
        builtin: false,
        contentType: r.content_type,
        size: r.byte_size,
        createdAt: r.created_at.toISOString(),
      })),
    ],
    zones: ZONE_IDS.map((id, i) => {
      const row = zones.get(i + 1);
      return row
        ? { id, image: choiceId(row), url: choiceUrl(row) }
        : { id, image: null, url: DEFAULT_ZONE_BACKGROUNDS[id] };
    }),
    puzzles: puzzles.map((row) => ({ puzzleId: row.key, image: choiceId(row), url: choiceUrl(row) })),
  };
}
