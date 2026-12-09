/**
 * Wire types of the chat (WebSocket only), shared by server and browser.
 * Keep this file free of Node/browser-only imports.
 *
 * - client → server `chat_send { text }`
 * - server → whole room `chat_message` (one new message)
 * - server → the joining connection `chat_history { messages }` (on every join and rejoin)
 */

/** Longest chat message, in characters (code points), after trimming. */
export const MAX_CHAT_MESSAGE_LENGTH = 200;

/** One chat message as players see it. The text is already filtered (bad words masked). */
export type ChatMessage = {
  id: string;
  /** Null when the sender's player row no longer exists. */
  playerId: string | null;
  nickname: string | null;
  text: string;
  /** ISO timestamp from the server clock. */
  sentAt: string;
};

/** Client → server: send a message to everyone in my room. */
export type ChatSendFrame = { type: "chat_send"; text: string };

/** Server → everyone in the room: a new message. */
export type ChatMessageFrame = { type: "chat_message" } & ChatMessage;

/** Server → one connection, right after `room_state`: every message of the room so far, oldest first. */
export type ChatHistoryFrame = { type: "chat_history"; messages: ChatMessage[] };
