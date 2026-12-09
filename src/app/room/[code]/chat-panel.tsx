"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { chatOff } from "../../../client/chat-off";
import type { WsMessage } from "../../../client/socket";
import { MAX_CHAT_MESSAGE_LENGTH, type ChatHistoryFrame, type ChatMessage, type ChatMessageFrame } from "../../../shared/chat";
import { errorText, texts } from "../../../texts";
import styles from "./chat-panel.module.css";

export interface ChatState {
  messages: ChatMessage[];
  /** Error code of the last refused `chat_send`, until the player types again. */
  error: string | null;
  clearError(): void;
  /** Pass to `useRoom(code, onMessage)`: handles the chat frames, ignores the rest. */
  onMessage(message: WsMessage): void;
}

/**
 * The room's chat messages, kept from the WebSocket: `chat_history` (full list, on every join and
 * rejoin) replaces them, `chat_message` adds one. Messages are kept while the chat is turned off.
 */
export function useChat(): ChatState {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const onMessage = useCallback((message: WsMessage) => {
    if (message.type === "chat_history") {
      setMessages((message as ChatHistoryFrame).messages);
    } else if (message.type === "chat_message") {
      const { id, playerId, nickname, text, sentAt } = message as ChatMessageFrame;
      // A message sent while we (re)joined can arrive both in the history and on its own.
      setMessages((list) => (list.some((m) => m.id === id) ? list : [...list, { id, playerId, nickname, text, sentAt }]));
    } else if (message.type === "error" && message.requestType === "chat_send") {
      setError(String(message.code));
    }
  }, []);
  const clearError = useCallback(() => setError(null), []);

  return { messages, error, clearError, onMessage };
}

const timeFormat = new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit" });

/**
 * Chat with everyone in the room. Each player can turn it off in their own browser (saved in
 * localStorage); the server never knows, and the messages keep arriving.
 */
export function ChatPanel({
  chat,
  playerId,
  connected,
  send,
}: {
  chat: ChatState;
  /** The player using this browser, to mark their own messages. */
  playerId: string;
  /** Frames sent while disconnected are dropped, so sending waits for the connection. */
  connected: boolean;
  send(message: WsMessage): void;
}) {
  // Server render and first paint assume "chat on"; the stored choice applies right after hydration.
  const off = useSyncExternalStore(chatOff.subscribe, chatOff.get, () => false);
  const [draft, setDraft] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const { messages, error, clearError } = chat;

  // Keep the newest message in view.
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages.length, off]);

  const text = draft.trim();
  // Count code points like the server does (an input's maxLength counts UTF-16 units, so an emoji would count twice).
  const length = [...text].length;
  const tooLong = length > MAX_CHAT_MESSAGE_LENGTH;
  const canSend = connected && length > 0 && !tooLong;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSend) return;
    send({ type: "chat_send", text });
    setDraft("");
  }

  const toggle = (
    <button type="button" className={styles.toggle} aria-pressed={off} onClick={chatOff.toggle}>
      {off ? texts.chat.turnOn : texts.chat.turnOff}
    </button>
  );

  return (
    <section className={`panel ${styles.chat}`} aria-labelledby="chat-heading">
      <header className={styles.header}>
        <h2 id="chat-heading">{texts.chat.heading}</h2>
        {toggle}
      </header>
      {off ? (
        <p className={styles.note}>{texts.chat.offNote}</p>
      ) : (
        <>
          {messages.length === 0 ? (
            <p className={styles.note}>{texts.chat.empty}</p>
          ) : (
            <ol ref={list} className={styles.messages} aria-live="polite">
              {messages.map((m) => {
                const mine = m.playerId === playerId;
                return (
                  <li key={m.id} className={mine ? styles.mine : undefined}>
                    <span className={styles.nickname}>{mine ? texts.chat.you : (m.nickname ?? texts.chat.unknownPlayer)}</span>{" "}
                    <bdi className={styles.text}>{m.text}</bdi>{" "}
                    <time className={styles.time} dateTime={m.sentAt}>
                      {timeFormat.format(new Date(m.sentAt))}
                    </time>
                  </li>
                );
              })}
            </ol>
          )}
          <form className={styles.form} onSubmit={onSubmit}>
            <label htmlFor="chat-input" className={styles.visuallyHidden}>
              {texts.chat.inputLabel}
            </label>
            <input
              id="chat-input"
              dir="auto"
              autoComplete="off"
              aria-invalid={tooLong}
              placeholder={texts.chat.placeholder}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) clearError();
              }}
            />
            <button type="submit" className="primary" disabled={!canSend}>
              {texts.chat.send}
            </button>
          </form>
          {!connected && <p className={styles.note}>{texts.chat.offline}</p>}
          {(error || tooLong) && (
            <p className={styles.error} role="alert">
              {errorText(error ?? "invalid_chat_message")}
            </p>
          )}
        </>
      )}
    </section>
  );
}
