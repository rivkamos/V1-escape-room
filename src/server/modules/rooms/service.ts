import { randomInt } from "node:crypto";
import type pg from "pg";
import type { Clock } from "../../clock";
import { inTransaction } from "../../db/transaction";
import { AppError } from "../../errors";
import type { Hub } from "../../ws/hub";
import {
  MAX_CODE_LENGTH,
  MAX_PLAYERS,
  MIN_CODE_LENGTH,
  type PlayerInput,
  type PlayerView,
  type RoomEntry,
  type RoomStatus,
  type RoomView,
} from "../../../shared/rooms";
import { isOnline } from "./channels";
import { closeIdleRooms, idleCutoff } from "./closing";

/** Upper-case Latin letters without I and O, which are easy to confuse with 1 and 0. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Tries per code length before moving on: shortest codes first, longer ones when short codes are crowded. */
const ATTEMPTS_PER_LENGTH = 10;

/** A pool or a client inside a transaction. */
type Queryable = pg.Pool | pg.PoolClient;

/** What the room service needs: the database, the clock, and the hub (which knows who is online). */
export interface RoomDeps {
  db: pg.Pool;
  clock: Clock;
  hub: Hub;
}

interface PlayerRow {
  id: string;
  nickname: string;
}

interface RoomRow {
  id: string;
  code: string;
  status: RoomStatus;
}

/** Opens a room with a fresh code; the creator is its first player. */
export async function createRoom({ db, clock, hub }: RoomDeps, input: PlayerInput): Promise<RoomEntry> {
  const now = clock.now();
  return inTransaction(db, async (client) => {
    const room = await insertRoomWithFreeCode(client, now);
    const player = toView(hub, await insertPlayer(client, room.id, input, now));
    return { room: { code: room.code, status: room.status, players: [player] }, player };
  });
}

/**
 * Adds a player to the active room with `code`. A browser already in the room gets its existing
 * player back (same id and nickname), so rejoining after a disconnect is the same call.
 */
export async function joinRoom(deps: RoomDeps, code: string, input: PlayerInput): Promise<RoomEntry> {
  const { db, clock, hub } = deps;
  const now = clock.now();
  const normalizedCode = normalizeRoomCode(code);
  // Outside the transaction: the room_closed it leads to would roll the close back.
  await closeIdleRooms(deps, normalizedCode);
  return inTransaction(db, async (client) => {
    // Locking the room row serialises joins to one room, so the cap and nickname checks hold.
    const room = await findActiveRoom(client, normalizedCode, { lock: true });

    const { rows: existing } = await client.query<PlayerRow & { browser_id: string }>(
      "SELECT id, nickname, browser_id FROM players WHERE room_id = $1",
      [room.id],
    );
    const returning = existing.find((p) => p.browser_id === input.browserId);
    let player: PlayerRow;
    if (returning) {
      player = { id: returning.id, nickname: returning.nickname };
    } else {
      if (existing.length >= MAX_PLAYERS) throw new AppError(409, "room_full");
      const wanted = nicknameKey(input.nickname);
      if (existing.some((p) => nicknameKey(p.nickname) === wanted)) throw new AppError(409, "nickname_taken");
      player = await insertPlayer(client, room.id, input, now);
    }
    await touchRoom(client, clock, room.id);
    return { room: await roomView(client, hub, room), player: toView(hub, player) };
  });
}

/**
 * The room with `code` as the browser `browserId` sees it, without joining. Throws `not_in_room` when
 * that browser has no player in the room. `roomId` is for the server only (it names the room's channel).
 */
export async function getRoomEntry(
  deps: RoomDeps,
  code: string,
  browserId: string,
): Promise<RoomEntry & { roomId: string }> {
  const { db, hub } = deps;
  const normalizedCode = normalizeRoomCode(code);
  await closeIdleRooms(deps, normalizedCode);
  const room = await findActiveRoom(db, normalizedCode, { lock: false });
  const { rows } = await db.query<PlayerRow>("SELECT id, nickname FROM players WHERE room_id = $1 AND browser_id = $2", [
    room.id,
    browserId,
  ]);
  const player = rows[0];
  if (!player) throw new AppError(403, "not_in_room");
  return { room: await roomView(db, hub, room), player: toView(hub, player), roomId: room.id };
}

/** The client-safe view of the room with id `roomId`, whatever its status. */
export async function getRoomView({ db, hub }: Pick<RoomDeps, "db" | "hub">, roomId: string): Promise<RoomView> {
  const { rows } = await db.query<RoomRow>("SELECT id, code, status FROM rooms WHERE id = $1", [roomId]);
  if (!rows[0]) throw new AppError(404, "room_not_found");
  return roomView(db, hub, rows[0]);
}

/**
 * Where the room is in the game: the 0-based position of its current puzzle in the fixed puzzle
 * order (the puzzles module maps it to a puzzle). Progression (issue #5) moves it forward.
 */
export async function currentPuzzlePosition(db: Queryable, roomId: string): Promise<number> {
  const { rows } = await db.query<{ current_puzzle_index: number }>("SELECT current_puzzle_index FROM rooms WHERE id = $1", [
    roomId,
  ]);
  if (!rows[0]) throw new AppError(404, "room_not_found");
  return rows[0].current_puzzle_index;
}

/**
 * Records player activity in a room: sets `last_activity_at`, which the 24h close (./closing.ts) reads.
 * Every handler of a player action calls it (join, answer, hint, chat message...), before it changes
 * anything. Throws `room_closed` when the room is closed or already idle for 24 hours (the next sweep
 * closes it and tells its players), so activity never brings a closed room back.
 */
export async function touchRoom(db: Queryable, clock: Clock, roomId: string): Promise<void> {
  const { rowCount } = await db.query(
    "UPDATE rooms SET last_activity_at = $2 WHERE id = $1 AND status <> 'closed' AND last_activity_at > $3",
    [roomId, clock.now(), idleCutoff(clock)],
  );
  if (!rowCount) throw new AppError(410, "room_closed");
}

/** Codes are stored upper case; players may type them in any case and with stray spaces. */
function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Two nicknames clash in a room when their keys are equal (ignores letter case). */
function nicknameKey(nickname: string): string {
  return nickname.toLocaleLowerCase();
}

function randomCode(length: number): string {
  let code = "";
  for (let i = 0; i < length; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** Inserts an open room under a code no other active (not closed) room holds. */
async function insertRoomWithFreeCode(client: pg.PoolClient, now: Date): Promise<RoomRow> {
  for (let length = MIN_CODE_LENGTH; length <= MAX_CODE_LENGTH; length++) {
    for (let attempt = 0; attempt < ATTEMPTS_PER_LENGTH; attempt++) {
      const { rows } = await client.query<RoomRow>(
        `INSERT INTO rooms (code, created_at, last_activity_at) VALUES ($1, $2, $2)
         ON CONFLICT (code) WHERE status <> 'closed' DO NOTHING
         RETURNING id, code, status`,
        [randomCode(length), now],
      );
      if (rows[0]) return rows[0];
    }
  }
  throw new Error("No free room code found");
}

async function insertPlayer(client: pg.PoolClient, roomId: string, input: PlayerInput, now: Date): Promise<PlayerRow> {
  const { rows } = await client.query<PlayerRow>(
    "INSERT INTO players (room_id, nickname, browser_id, joined_at) VALUES ($1, $2, $3, $4) RETURNING id, nickname",
    [roomId, input.nickname, input.browserId, now],
  );
  return rows[0]!;
}

/** The open or finished room with `code`; otherwise room_closed or room_not_found. `lock` takes a row lock (inside a transaction). */
async function findActiveRoom(db: Queryable, code: string, options: { lock: boolean }): Promise<RoomRow> {
  const { rows } = await db.query<RoomRow>(
    `SELECT id, code, status FROM rooms WHERE code = $1 AND status <> 'closed'${options.lock ? " FOR UPDATE" : ""}`,
    [code],
  );
  if (rows[0]) return rows[0];
  // Tell "closed" apart from "never existed".
  const { rowCount } = await db.query("SELECT 1 FROM rooms WHERE code = $1 AND status = 'closed' LIMIT 1", [code]);
  throw rowCount ? new AppError(410, "room_closed") : new AppError(404, "room_not_found");
}

async function roomView(db: Queryable, hub: Hub, room: RoomRow): Promise<RoomView> {
  const { rows } = await db.query<PlayerRow>(
    "SELECT id, nickname FROM players WHERE room_id = $1 ORDER BY join_order",
    [room.id],
  );
  return { code: room.code, status: room.status, players: rows.map((p) => toView(hub, p)) };
}

function toView(hub: Hub, player: PlayerRow): PlayerView {
  return { id: player.id, nickname: player.nickname, online: isOnline(hub, player.id) };
}
