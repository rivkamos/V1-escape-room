import type { ModuleFactory } from "../../module";
import type { ChatHistoryFrame, ChatMessageFrame } from "../../../shared/chat";
import { publishToRoom, requireRoomMember, touchRoom } from "../rooms";
import { parseChatText } from "./input";
import { listMessages, saveMessage } from "./service";
import { maskBadWords } from "./word-filter";

/**
 * Chat: room-only messages over WebSocket, basic word filter, history until the room closes.
 *
 * WebSocket (wire types: src/shared/chat.ts):
 * - `chat_send { text }` → `chat_message` to everyone in the sender's room (the sender included).
 *   The text is trimmed, 1-200 characters (else `invalid_chat_message`), and stored and sent with
 *   bad words masked (word list: ./bad-words.ts). The original words are never stored.
 *   Errors: `not_in_room` (before `room_join`), `invalid_chat_message`, `room_closed`.
 * - on every `room_join` (first join and rejoin) → `chat_history` to that connection, right after `room_state`
 */
export const chatModule: ModuleFactory = ({ db, clock, hub }) => ({
  name: "chat",
  routes: [],
  ws: {
    async chat_send(conn, message) {
      const { roomId, playerId } = requireRoomMember(conn);
      const text = maskBadWords(parseChatText(message.text));
      const saved = await saveMessage(db, clock, roomId, playerId, text);
      await touchRoom(db, clock, roomId);
      const frame: ChatMessageFrame = { type: "chat_message", ...saved };
      publishToRoom(hub, roomId, frame);
    },
  },
  async onRoomJoin(conn, { roomId }) {
    const frame: ChatHistoryFrame = { type: "chat_history", messages: await listMessages(db, roomId) };
    conn.send(frame);
  },
});
