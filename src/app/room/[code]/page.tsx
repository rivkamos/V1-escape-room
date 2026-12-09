"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { WsMessage } from "../../../client/socket";
import { usePuzzle } from "../../../client/use-puzzle";
import { useRoom } from "../../../client/use-room";
import { MAX_PLAYERS } from "../../../shared/rooms";
import { errorText, texts } from "../../../texts";
import { PuzzlePanel } from "../../puzzles/puzzle-panel";
import styles from "../../rooms.module.css";
import { ChatPanel, useChat } from "./chat-panel";

/**
 * The room a player is in (S03 lobby), kept live over the WebSocket: full state on connect and on
 * every reconnect, then pushed updates (no polling, no refresh). A browser that has not joined yet
 * (e.g. opened a shared link) is sent to the home screen with the code filled in, to pick a nickname
 * there. Layout: lobby on the inline start (right), chat on the inline end (left), 300px.
 */
export default function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const chat = useChat();
  const puzzle = usePuzzle();
  const { onMessage: chatMessage } = chat;
  const { handleMessage: puzzleMessage } = puzzle;
  // Both panels see every frame and keep only their own types.
  const onMessage = useCallback(
    (message: WsMessage) => {
      chatMessage(message);
      puzzleMessage(message);
    },
    [chatMessage, puzzleMessage],
  );
  const { connection, send } = useRoom(code, onMessage);

  useEffect(() => {
    if (connection.kind === "not_in_room") router.replace(`/?code=${encodeURIComponent(code)}`);
  }, [connection.kind, code, router]);

  if (connection.kind === "error") {
    return (
      <main>
        <div className={`panel ${styles.state}`}>
          <p className="error-text" role="alert">
            {errorText(connection.code)}
          </p>
          <Link className="button primary" href="/">
            {texts.room.backHome}
          </Link>
        </div>
      </main>
    );
  }

  if (connection.kind !== "ready") {
    return (
      <main>
        <div className={`panel ${styles.state}`}>
          <p role="status" aria-busy="true">
            {texts.room.loading}
          </p>
        </div>
      </main>
    );
  }

  const { entry, status } = connection;
  const { players } = entry.room;

  return (
        <PuzzlePanel
          state={puzzle.state}
          send={send}
          onAnswerSent={puzzle.answerSent}
          connected={status === "connected"}
        />
      <ChatPanel chat={chat} playerId={entry.player.id} connected={status === "connected"} send={send} />
    </main>
  );
}

/** Copies the room code, with a short spoken and visible confirmation. */
function CopyCode({ code }: { code: string }) {
  const [result, setResult] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (result === "idle") return;
    const timer = window.setTimeout(() => setResult("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setResult("copied");
    } catch {
      setResult("failed");
    }
  }

  return (
    <div>
      <button type="button" onClick={() => void copy()}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
        {texts.room.copyCode}
      </button>
      <p className={`${styles.copyStatus} ${result === "failed" ? "error-text" : "success-text"}`} role="status">
        {result === "copied" ? texts.room.copied : result === "failed" ? texts.room.copyFailed : ""}
      </p>
    </div>
  );
}
