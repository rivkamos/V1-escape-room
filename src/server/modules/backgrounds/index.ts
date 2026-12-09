import { MAX_BACKGROUND_BYTES, ZONE_IDS, type BackgroundsStateFrame } from "../../../shared/backgrounds";
import { AppError } from "../../errors";
import type { ApiRequest, ApiResponse, ModuleFactory } from "../../module";
import { createAdminAuth } from "../admin/auth";
import { checkUpload } from "./files";
import {
  adminBackgrounds,
  chooseForPuzzle,
  chooseForZone,
  deleteImage,
  gameBackgrounds,
  insertImage,
  readImage,
  uploadUrl,
} from "./repo";

/** Hub channel of every connection in a room: they all get `backgrounds_state` when the admin changes one. */
const CHANNEL = "backgrounds";

/** Headers of a served upload. */
const FILE_HEADERS = {
  // An id never names other bytes: cache for good.
  "cache-control": "public, max-age=31536000, immutable",
  "x-content-type-options": "nosniff",
  // An SVG opened on its own runs no script and loads nothing.
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "cross-origin-resource-policy": "same-origin",
};

/**
 * Room illustrations (#18): which background each zone and puzzle shows.
 *
 * Players:
 * - `GET /api/backgrounds` → GameBackgrounds `{ cave, zones: [{ id, url }], puzzles: { [puzzleId]: url } }`.
 * - `GET /api/backgrounds/files/<uuid>.<ext>` → an uploaded image (immutable, cached for a year).
 * - WS `backgrounds_state { backgrounds }`: on every room join and rejoin, and pushed to every
 *   connected room after each admin change.
 * Admin (`Authorization: Bearer`, checked by the admin module's auth; else `admin_unauthorized`):
 * - `GET /api/admin/backgrounds` → AdminBackgrounds (the library and every choice).
 * - `POST /api/admin/backgrounds/images`: the raw image as the body, with its Content-Type
 *   (webp/avif/png/jpeg/svg, at most 2 MB) → 201 `{ image, backgrounds }`. Errors:
 *   `background_file_type` (415, also when the bytes are not of that type), `background_file_unsafe`
 *   (400, an SVG with a script), `body_too_large` (413).
 * - `DELETE /api/admin/backgrounds/images/:id` → AdminBackgrounds; what showed it goes back to default.
 *   Refused with `background_in_use` (409) while an image_click puzzle's picture is that image.
 * - `PUT /api/admin/backgrounds/zones/:zone` (1-5) and `PUT /api/admin/backgrounds/puzzles/:id`
 *   `{ image: id | null }` → AdminBackgrounds. `image` is a built-in key (e.g. "spain") or an
 *   upload's id; null restores the default. Errors: `background_not_found`, `puzzle_not_found`, `not_found`.
 * Uploads live in Postgres (Render's disk does not last), and their file names play no part.
 */
export const backgroundsModule: ModuleFactory = ({ db, clock, config, hub }) => {
  const auth = createAdminAuth(config, clock);

  const guarded =
    (handler: (req: ApiRequest) => Promise<ApiResponse>) =>
    (req: ApiRequest): Promise<ApiResponse> => {
      auth.require(req);
      return handler(req);
    };

  /** Pushes the state to every room, one push at a time, so the last one sent is the latest. */
  let pushing: Promise<void> = Promise.resolve();
  function pushToRooms(): Promise<void> {
    pushing = pushing
      .then(async () => {
        const frame: BackgroundsStateFrame = { type: "backgrounds_state", backgrounds: await gameBackgrounds(db) };
        hub.publish(CHANNEL, frame);
      })
      .catch((err: unknown) => console.error("backgrounds push failed", err));
    return pushing;
  }

  /** After a change: tell the rooms, then reply with the admin's view. */
  async function changed(): Promise<ApiResponse> {
    await pushToRooms();
    return { body: await adminBackgrounds(db) };
  }

  function choiceOf(body: unknown): string | null {
    const image = (body as { image?: unknown } | undefined)?.image;
    if (image === null || typeof image === "string") return image;
    throw new AppError(400, "bad_request");
  }

  return {
    name: "backgrounds",
    routes: [
      {
        method: "GET",
        path: "/api/backgrounds",
        handler: async () => ({ body: await gameBackgrounds(db) }),
      },
      {
        method: "GET",
        path: "/api/backgrounds/files/:file",
        async handler(req) {
          const file = req.params.file!;
          const id = file.split(".")[0]!;
          // Ids are served in lower case only: one URL per image.
          const image = await readImage(db, id);
          if (!image || uploadUrl(id.toLowerCase(), image.contentType) !== `/api/backgrounds/files/${file}`) {
            throw new AppError(404, "background_not_found");
          }
          return { file: { contentType: image.contentType, data: image.data, headers: FILE_HEADERS } };
        },
      },
      {
        method: "GET",
        path: "/api/admin/backgrounds",
        handler: guarded(async () => ({ body: await adminBackgrounds(db) })),
      },
      {
        method: "POST",
        path: "/api/admin/backgrounds/images",
        rawBody: { maxBytes: MAX_BACKGROUND_BYTES },
        handler: guarded(async (req) => {
          if (!(req.body instanceof Buffer)) throw new AppError(415, "background_file_type");
          const type = checkUpload(req.headers["content-type"], req.body);
          const id = await insertImage(db, type, req.body, clock.now());
          // Nothing shows a new image yet: the rooms need no push.
          const backgrounds = await adminBackgrounds(db);
          return { status: 201, body: { image: backgrounds.images.find((i) => i.id === id), backgrounds } };
        }),
      },
      {
        method: "DELETE",
        path: "/api/admin/backgrounds/images/:id",
        handler: guarded(async (req) => {
          await deleteImage(db, req.params.id!);
          return changed();
        }),
      },
      {
        method: "PUT",
        path: "/api/admin/backgrounds/zones/:zone",
        handler: guarded(async (req) => {
          const raw = req.params.zone!;
          if (!/^[1-9]$/.test(raw) || Number(raw) > ZONE_IDS.length) throw new AppError(404, "not_found");
          await chooseForZone(db, Number(raw), choiceOf(req.body), clock.now());
          return changed();
        }),
      },
      {
        method: "PUT",
        path: "/api/admin/backgrounds/puzzles/:id",
        handler: guarded(async (req) => {
          await chooseForPuzzle(db, req.params.id!, choiceOf(req.body), clock.now());
          return changed();
        }),
      },
    ],
    async onRoomJoin(conn) {
      hub.join(conn, CHANNEL);
      const frame: BackgroundsStateFrame = { type: "backgrounds_state", backgrounds: await gameBackgrounds(db) };
      conn.send(frame);
    },
    stop: () => pushing,
  };
};
