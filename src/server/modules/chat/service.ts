import type pg from "pg";
import type { Clock } from "../../clock";
import { AppError } from "../../errors";
import type { ChatMessage } from "../../../shared/chat";

interface MessageRow {
  id: string;
  player_id: string | null;
  nickname: string | null;
  text: string;
  created_at: Date;
}

/**
 * Stores a message from `playerId` in `roomId`; returns it as players see it. Throws `room_closed`
 * when the room has closed (its chat ends with it).
 */
export async function saveMessage(
  db: pg.Pool,
  clock: Clock,
  roomId: string,
  playerId: string,
  text: string,
): Promise<ChatMessage> {
  // Checking the status inside the INSERT means a room closing at the same moment cannot slip a message in.
  const { rows } = await db.query<MessageRow>(
    `WITH inserted AS (
       INSERT INTO messages (room_id, player_id, text, created_at)
       SELECT id, $2, $3, $4 FROM rooms WHERE id = $1 AND status <> 'closed'
       RETURNING id, player_id, text, created_at
     )
     SELECT inserted.*, players.nickname FROM inserted LEFT JOIN players ON players.id = inserted.player_id`,
    [roomId, playerId, text, clock.now()],
  );
  if (!rows[0]) throw new AppError(410, "room_closed");
  return toChatMessage(rows[0]);
}

/** Every message of the room, oldest first. */
export async function listMessages(db: pg.Pool, roomId: string): Promise<ChatMessage[]> {
  const { rows } = await db.query<MessageRow>(
    `SELECT messages.id, messages.player_id, players.nickname, messages.text, messages.created_at
     FROM messages LEFT JOIN players ON players.id = messages.player_id
     WHERE messages.room_id = $1
     ORDER BY messages.created_at, messages.id`,
    [roomId],
  );
  return rows.map(toChatMessage);
}

function toChatMessage(row: MessageRow): ChatMessage {
  return {
    id: String(row.id),
    playerId: row.player_id,
    nickname: row.nickname,
    text: row.text,
    sentAt: row.created_at.toISOString(),
  };
}
