import { randomInt } from "node:crypto";
import type pg from "pg";
import type { Clock } from "../../clock";
import { AppError } from "../../errors";
import {
  MAX_PLAYERS,
  type PlayerInput,
  type PlayerView,
  type RoomEntry,
  type RoomStatus,
  type RoomView,
} from "../../../shared/rooms";

/** Upper-case Latin letters without I and O, which are easy to confuse with 1 and 0. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Tries per code length before moving on: 4 letters first, then 5 when 4-letter codes are crowded. */
const ATTEMPTS_PER_LENGTH = 10;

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
    const { rows: roomRows } = await client.query<RoomRow>(
      "SELECT id, code, status FROM rooms WHERE code = $1 AND status <> 'closed' FOR UPDATE",
      [normalizedCode],
    );
    const room = roomRows[0];
    if (!room) throw await missingRoomError(client, normalizedCode);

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

/** Codes are stored upper case; players may type them in any case and with stray spaces. */
export function normalizeRoomCode(code: string): string {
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
  for (const length of [4, 5]) {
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

/** No active room has this code: tell "closed" apart from "never existed". */
async function missingRoomError(client: pg.PoolClient, code: string): Promise<AppError> {
  const { rowCount } = await client.query("SELECT 1 FROM rooms WHERE code = $1 AND status = 'closed' LIMIT 1", [code]);
  return rowCount ? new AppError(410, "room_closed") : new AppError(404, "room_not_found");
}

async function roomView(client: pg.PoolClient, room: RoomRow): Promise<RoomView> {
  const { rows } = await client.query<PlayerView>(
    "SELECT id, nickname FROM players WHERE room_id = $1 ORDER BY join_order",
    [room.id],
  );
  return { code: room.code, status: room.status, players: rows };
}

async function inTransaction<T>(db: pg.Pool, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
