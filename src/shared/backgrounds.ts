/**
 * Default room illustrations (hand-authored SVGs in `public/backgrounds/`, no human figures).
 * Shared by server and browser. Zones (#13) and admin background choices (#18) start from here.
 */

/** The 5 cave zones, in route order. */
export const ZONE_IDS = ["land_of_israel", "babylon", "spain", "eastern_europe", "jerusalem"] as const;

export type ZoneId = (typeof ZONE_IDS)[number];

/** Background of the cave entrance: the home screen, the lobby and anything outside a zone. */
export const CAVE_BACKGROUND = "/backgrounds/cave-entrance.svg";

/** Default background URL of each zone. */
export const DEFAULT_ZONE_BACKGROUNDS: Readonly<Record<ZoneId, string>> = {
  land_of_israel: "/backgrounds/land-of-israel.svg",
  babylon: "/backgrounds/babylon.svg",
  spain: "/backgrounds/spain.svg",
  eastern_europe: "/backgrounds/eastern-europe.svg",
  jerusalem: "/backgrounds/jerusalem.svg",
};

/** Body of `GET /api/backgrounds`. */
export interface BackgroundsResponse {
  cave: string;
  zones: { id: ZoneId; url: string }[];
}

/**
 * Keys of the built-in illustrations the admin can choose for a zone or a puzzle (#18): the cave
 * entrance and the 5 zone defaults.
 */
export type BuiltinBackgroundId = "cave_entrance" | ZoneId;

/** URL of each built-in illustration, by key. */
export const BUILTIN_BACKGROUNDS: Readonly<Record<BuiltinBackgroundId, string>> = {
  cave_entrance: CAVE_BACKGROUND,
  ...DEFAULT_ZONE_BACKGROUNDS,
};

/** Image types an admin may upload, with the file extension of their served URL. */
export const BACKGROUND_UPLOAD_TYPES = {
  "image/webp": "webp",
  "image/avif": "avif",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
} as const;

export type BackgroundUploadType = keyof typeof BACKGROUND_UPLOAD_TYPES;

/** Largest upload, in bytes (2 MB). */
export const MAX_BACKGROUND_BYTES = 2 * 1024 * 1024;

/**
 * What the game shows (`GET /api/backgrounds`, and the `backgrounds_state` frame): a puzzle shows
 * `puzzles[puzzle.id]` if there is one, else its zone's URL; outside a zone the cave entrance.
 */
export interface GameBackgrounds extends BackgroundsResponse {
  /** Puzzle id → URL, only for puzzles the admin gave their own background. */
  puzzles: Record<string, string>;
}

/**
 * `backgrounds_state { backgrounds }`, server → client: sent on every room join and rejoin, and
 * pushed to every room when the admin changes a background.
 */
export type BackgroundsStateFrame = { type: "backgrounds_state"; backgrounds: GameBackgrounds };

/** A background the admin can choose: built-in (`id` is its key) or uploaded (`id` is a uuid). */
export interface BackgroundImage {
  id: string;
  url: string;
  builtin: boolean;
  /** Uploaded images only. */
  contentType?: BackgroundUploadType;
  /** Uploaded images only: size in bytes. */
  size?: number;
  /** Uploaded images only: ISO upload time. */
  createdAt?: string;
}

/**
 * The admin's view (`GET /api/admin/backgrounds`, and the reply of every change). `image` is the id
 * of the chosen BackgroundImage, or null for the default (a zone: its own illustration; a puzzle:
 * its zone's background).
 */
export interface AdminBackgrounds {
  /** Built-in illustrations first, then uploads, newest first. */
  images: BackgroundImage[];
  zones: { id: ZoneId; image: string | null; url: string }[];
  /** Puzzles with their own background only. */
  puzzles: { puzzleId: string; image: string; url: string }[];
}

/** Body of `PUT /api/admin/backgrounds/zones/:zone` and `PUT /api/admin/backgrounds/puzzles/:id`. */
export interface BackgroundChoice {
  /** A BackgroundImage id, or null for the default. */
  image: string | null;
}
