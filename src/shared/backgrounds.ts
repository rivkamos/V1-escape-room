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

export function isZoneId(value: string): value is ZoneId {
  return (ZONE_IDS as readonly string[]).includes(value);
}

/** Body of `GET /api/backgrounds`. */
export interface BackgroundsResponse {
  cave: string;
  zones: { id: ZoneId; url: string }[];
}
