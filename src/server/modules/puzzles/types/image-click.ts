import type { PuzzleTypeDefinition } from ".";
import { DEFAULT_ZONE_BACKGROUNDS, ZONE_IDS } from "../../../../shared/backgrounds";
import type { ImageClickRegion } from "../../../../shared/puzzles";
import { AppError } from "../../../errors";
import { basePublicView, type Puzzle } from "../puzzle";

/**
 * Clicking objects in a picture (user story 34).
 * - `content`: `{ image?, imageAlt?, regions: [{ id, label, x, y, width, height, reveal? }] }`.
 *   `image` is a same-origin path to a 16:9 picture (e.g. "/backgrounds/spain.svg"); without one (or
 *   with any other URL) the zone's default background is shown. Region position and size are
 *   percentages (0-100) of the picture. A region with a missing or malformed field is left out.
 *   `reveal` is what an object shows when picked. It is public, so it must never give the answer
 *   away, and it is sent only when every region has one (otherwise having one would mark the
 *   objects that matter). Only these fields are sent to players; anything else in `content` stays
 *   on the server.
 * - `accepted_answers`: an array of region ids, the objects to find (order does not matter). Ids
 *   that name no shown region are ignored. The admin screen should refuse a puzzle whose accepted
 *   ids are empty or name no region: no pick can solve it.
 * - answer: an array of distinct region ids of this puzzle. It is correct when it is exactly the
 *   accepted set. Players are told how many objects to pick (`select`), never which.
 */
export const imageClickPuzzle: PuzzleTypeDefinition = {
  toPublicView(puzzle) {
    const content = asRecord(puzzle.content);
    const regions = regionsOf(puzzle);
    const showReveals = regions.every((r) => r.reveal !== undefined);
    return {
      ...basePublicView(puzzle),
      type: "image_click",
      image: localImage(content.image) ?? zoneImage(puzzle.zone),
      imageAlt: typeof content.imageAlt === "string" ? content.imageAlt : "",
      regions: showReveals ? regions : regions.map(({ id, label, x, y, width, height }) => ({ id, label, x, y, width, height })),
      select: Math.max(1, acceptedIds(puzzle, regions).size),
    };
  },
  check(puzzle, answer) {
    const regions = regionsOf(puzzle);
    const ids = new Set(regions.map((r) => r.id));
    if (
      !Array.isArray(answer) ||
      answer.length === 0 ||
      !answer.every((id): id is string => typeof id === "string" && ids.has(id)) ||
      new Set(answer).size !== answer.length
    ) {
      throw new AppError(400, "bad_request");
    }
    const accepted = acceptedIds(puzzle, regions);
    return answer.length === accepted.size && answer.every((id) => accepted.has(id));
  },
  validate({ content, acceptedAnswers }) {
    // Admin screen: every region well formed (none silently left out), a local image if any, and
    // accepted ids that are distinct and each name a region, so some pick can solve the puzzle.
    const raw = content.regions;
    const regions = regionsOf({ content } as Puzzle);
    const contentOk =
      Array.isArray(raw) &&
      raw.length > 0 &&
      regions.length === raw.length &&
      (content.image === undefined || localImage(content.image) !== undefined) &&
      (content.imageAlt === undefined || typeof content.imageAlt === "string");
    if (!contentOk) throw new AppError(400, "invalid_puzzle_content");
    const ids = new Set(regions.map((r) => r.id));
    const answersOk =
      Array.isArray(acceptedAnswers) &&
      acceptedAnswers.length > 0 &&
      new Set(acceptedAnswers).size === acceptedAnswers.length &&
      acceptedAnswers.every((id) => typeof id === "string" && ids.has(id));
    if (!answersOk) throw new AppError(400, "invalid_accepted_answers");
  },
};

/** A same-origin absolute path to an image: no scheme, no host, no `..`, no quotes or brackets. */
const LOCAL_IMAGE =
  /^\/(?:[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:svg|png|jpe?g|webp|avif)$/i;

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
    const { id, label, x, y, width, height, reveal } = asRecord(item);
    if (typeof id !== "string" || id === "" || seen.has(id) || typeof label !== "string" || label === "") continue;
    if (!isPercent(x) || !isPercent(y) || !isPercent(width) || !isPercent(height)) continue;
    seen.add(id);
    const region: ImageClickRegion = { id, label, x, y, width, height };
    if (typeof reveal === "string" && reveal !== "") region.reveal = reveal;
    regions.push(region);
  }
  return regions;
}

/** The accepted region ids that name one of `regions`. */
function acceptedIds(puzzle: Puzzle, regions: ImageClickRegion[]): Set<string> {
  const shown = new Set(regions.map((r) => r.id));
  const accepted = Array.isArray(puzzle.acceptedAnswers) ? puzzle.acceptedAnswers : [];
  return new Set(accepted.filter((a): a is string => typeof a === "string" && shown.has(a)));
}

function isPercent(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
