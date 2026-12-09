import type { PuzzleTypeDefinition } from ".";
import { DEFAULT_ZONE_BACKGROUNDS, ZONE_IDS } from "../../../../shared/backgrounds";
import type { ImageClickRegion } from "../../../../shared/puzzles";
import { AppError } from "../../../errors";
import { basePublicView, type Puzzle } from "../puzzle";

/**
 * Clicking objects in a picture (user story 34).
 * - `content`: `{ image?, imageAlt?, regions: [{ id, label, x, y, width, height, reveal? }] }`.
 *   `image` is a same-origin path (e.g. "/backgrounds/spain.svg"); without one (or with any other
 *   URL) the zone's default background is shown. Region position and size are percentages of the
 *   picture. Only these fields are sent to players; anything else in `content` stays on the server.
 * - `accepted_answers`: an array of region ids, the objects to find (order does not matter).
 * - answer: an array of distinct region ids of this puzzle. It is correct when it is exactly the
 *   accepted set. Players are told how many objects to pick (`select`), never which.
 */
export const imageClickPuzzle: PuzzleTypeDefinition = {
  toPublicView(puzzle) {
    const content = asRecord(puzzle.content);
    return {
      ...basePublicView(puzzle),
      type: "image_click",
      image: localImage(content.image) ?? zoneImage(puzzle.zone),
      imageAlt: typeof content.imageAlt === "string" ? content.imageAlt : "",
      regions: regionsOf(puzzle),
      select: Math.max(1, acceptedIds(puzzle).length),
    };
  },
  check(puzzle, answer) {
    const ids = new Set(regionsOf(puzzle).map((r) => r.id));
    if (
      !Array.isArray(answer) ||
      answer.length === 0 ||
      !answer.every((id): id is string => typeof id === "string" && ids.has(id)) ||
      new Set(answer).size !== answer.length
    ) {
      throw new AppError(400, "bad_request");
    }
    const accepted = new Set(acceptedIds(puzzle));
    return answer.length === accepted.size && answer.every((id) => accepted.has(id));
  },
};

/** A same-origin absolute path to an image: no scheme, no host, no `..`. */
const LOCAL_IMAGE = /^\/(?!\/)(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:svg|png|jpe?g|webp)$/;

function localImage(value: unknown): string | undefined {
  return typeof value === "string" && LOCAL_IMAGE.test(value) ? value : undefined;
}

function zoneImage(zone: number): string {
  const id = ZONE_IDS[zone - 1];
  return id ? DEFAULT_ZONE_BACKGROUNDS[id] : DEFAULT_ZONE_BACKGROUNDS.land_of_israel;
}

/** The puzzle's well-formed regions (first of each id), with their public fields only. */
function regionsOf(puzzle: Puzzle): ImageClickRegion[] {
  const raw = asRecord(puzzle.content).regions;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const regions: ImageClickRegion[] = [];
  for (const item of raw) {
    const r = asRecord(item);
    const { id, label, x, y, width, height, reveal } = r;
    if (typeof id !== "string" || id === "" || seen.has(id) || typeof label !== "string") continue;
    if (![x, y, width, height].every(isPercent)) continue;
    seen.add(id);
    const region: ImageClickRegion = {
      id,
      label,
      x: x as number,
      y: y as number,
      width: width as number,
      height: height as number,
    };
    if (typeof reveal === "string" && reveal !== "") region.reveal = reveal;
    regions.push(region);
  }
  return regions;
}

function acceptedIds(puzzle: Puzzle): string[] {
  if (!Array.isArray(puzzle.acceptedAnswers)) return [];
  return [...new Set(puzzle.acceptedAnswers.filter((a): a is string => typeof a === "string"))];
}

function isPercent(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
