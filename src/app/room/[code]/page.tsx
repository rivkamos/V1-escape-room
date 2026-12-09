"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { usePuzzle } from "../../../client/use-puzzle";
import { useRoom } from "../../../client/use-room";
import { errorText, texts } from "../../../texts";
import { PuzzlePanel } from "../../puzzles/puzzle-panel";
import styles from "../../rooms.module.css";

/**
 * The room a player is in, kept live over the WebSocket: full state on connect and on every
 * reconnect, then pushed updates (no polling, no refresh). A browser that has not joined yet (e.g.
 * opened a shared link) is sent to the home screen with the code filled in, to pick a nickname there.
 */
export default function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const puzzle = usePuzzle();
  const { connection, send } = useRoom(code, puzzle.handleMessage);

  useEffect(() => {
    if (connection.kind === "not_in_room") router.replace(`/?code=${encodeURIComponent(code)}`);
  }, [connection.kind, code, router]);

  if (connection.kind === "error") {
    return (
      <main>
        <p className={styles.message} role="alert">
          {errorText(connection.code)}
        </p>
        <Link href="/">{texts.room.backHome}</Link>
      </main>
    );
  }

  if (connection.kind !== "ready") {
    return (
      <main>
        <p aria-busy="true">{texts.room.loading}</p>
      </main>
    );
  }

  const { entry, status } = connection;
  const online = entry.room.players.filter((p) => p.online);

  return (
    <main>
      <h1>{texts.room.heading}</h1>
      {status !== "connected" && (
        <p className={styles.connection} role="status">
          {texts.room.reconnecting}
        </p>
      )}
      <section className={styles.panel} aria-labelledby="room-code-label">
        <p id="room-code-label">{texts.room.codeLabel}</p>
        <p className={styles.roomCode} dir="ltr">
          {entry.room.code}
        </p>
        <p className={styles.hint}>{texts.room.shareHint}</p>
      </section>
      <PuzzlePanel state={puzzle.state} send={send} />
      <section className={styles.panel} aria-labelledby="players-heading">
        <h2 id="players-heading">{texts.room.playersHeading}</h2>
        <ul className={styles.players} aria-live="polite">
          {online.map((p) => (
            <li key={p.id}>
              {p.nickname} {p.id === entry.player.id && <span className={styles.hint}>{texts.room.you}</span>}
            </li>
          ))}
        </ul>
      </section>
      <p className={styles.panel}>
        <Link href="/">{texts.room.leave}</Link>
      </p>
    </main>
  );
}
