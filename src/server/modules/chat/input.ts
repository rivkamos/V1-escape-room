import { AppError } from "../../errors";
import { MAX_CHAT_MESSAGE_LENGTH } from "../../../shared/chat";

/**
 * Validates the `text` of a `chat_send` frame and returns it trimmed. Throws `invalid_chat_message`
 * unless it is a string of 1 to MAX_CHAT_MESSAGE_LENGTH characters after trimming.
 */
export function parseChatText(text: unknown): string {
  if (typeof text !== "string") throw new AppError(400, "invalid_chat_message");
  const trimmed = text.trim();
  // Count code points, so an emoji is one character, not two UTF-16 units.
  const length = [...trimmed].length;
  if (length < 1 || length > MAX_CHAT_MESSAGE_LENGTH) throw new AppError(400, "invalid_chat_message");
  return trimmed;
}
