import { randomInt } from "node:crypto";
import type pg from "pg";
import type { Clock } from "../../clock";
import { inTransaction } from "../../db/transaction";
import { AppError } from "../../errors";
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

/** Upper-case Latin letters without I and O, which are easy to confuse with 1 and 0. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Tries per code length before moving on: shortest codes first, longer ones when short codes are crowded. */
const ATTEMPTS_PER_LENGTH = 10;

/** A pool or a client inside a transaction. */
type Queryable = pg.Pool | pg.PoolClient;

interface RoomRow {
  id: string;
  code: string;
  status: RoomStatus;
}

/** Opens a room with a fresh code; the creator is its first player. */
export async function createRoom(db: pg.Pool, clock: Clock, input: PlayerInput): Promise<RoomEntry> {
  const now = clock.now();
  return inTransaction(db, async (client) => {
    const room = await insertRoomWithFreeCode(client, now);
    const player = await insertPlayer(client, room.id, input, now);
    return { room: { code: room.code, status: room.status, players: [player] }, player };
  });
}

/**
 * Adds a player to the active room with `code`. A browser already in the room gets its existing
 * player back (same id and nickname), so rejoining after a disconnect is the same call.
 */
export async function joinRoom(db: pg.Pool, clock: Clock, code: string, input: PlayerInput): Promise<RoomEntry> {
  const now = clock.now();
  const normalizedCode = normalizeRoomCode(code);
  return inTransaction(db, async (client) => {
    // Locking the room row serialises joins to one room, so the cap and nickname checks hold.
    const room = await findActiveRoom(client, normalizedCode, { lock: true });

    const { rows: existing } = await client.query<PlayerView & { browser_id: string }>(
      "SELECT id, nickname, browser_id FROM players WHERE room_id = $1",
      [room.id],
    );
    const returning = existing.find((p) => p.browser_id === input.browserId);
    let player: PlayerView;
    if (returning) {
      player = { id: returning.id, nickname: returning.nickname };
    } else {
      if (existing.length >= MAX_PLAYERS) throw new AppError(409, "room_full");
      const wanted = nicknameKey(input.nickname);
      if (existing.some((p) => nicknameKey(p.nickname) === wanted)) throw new AppError(409, "nickname_taken");
      player = await insertPlayer(client, room.id, input, now);
    }
    await client.query("UPDATE rooms SET last_activity_at = $2 WHERE id = $1", [room.id, now]);
    return { room: await roomView(client, room), player };
  });
}

/**
 * The room with `code` as the browser `browserId` sees it, without joining. Throws `not_in_room` when
 * that browser has no player in the room. Use it to send full state on (re)connect.
 */
export async function getRoomEntry(db: pg.Pool, code: string, browserId: string): Promise<RoomEntry> {
  const room = await findActiveRoom(db, normalizeRoomCode(code), { lock: false });
  const { rows } = await db.query<PlayerView>("SELECT id, nickname FROM players WHERE room_id = $1 AND browser_id = $2", [
    room.id,
    browserId,
  ]);
  const player = rows[0];
  if (!player) throw new AppError(403, "not_in_room");
  return { room: await roomView(db, room), player };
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

async function insertPlayer(client: pg.PoolClient, roomId: string, input: PlayerInput, now: Date): Promise<PlayerView> {
  const { rows } = await client.query<PlayerView>(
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

async function roomView(db: Queryable, room: RoomRow): Promise<RoomView> {
  const { rows } = await db.query<PlayerView>(
    "SELECT id, nickname FROM players WHERE room_id = $1 ORDER BY join_order",
    [room.id],
  );
  return { code: room.code, status: room.status, players: rows };
}
