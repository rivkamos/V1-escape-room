"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getBrowserId } from "../../../client/identity";
import { getRoom } from "../../../client/rooms-api";
import type { RoomEntry } from "../../../shared/rooms";
import { errorText, texts } from "../../../texts";
import styles from "../../rooms.module.css";

/**
 * The room a player is in. It only reads the room: a browser that has not joined yet (e.g. opened a
 * shared link) is sent to the home screen with the code filled in, to pick a nickname and join there.
 * Live updates of the player list arrive with the WebSocket sync (issue #3).
 */
export default function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [entry, setEntry] = useState<RoomEntry | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getRoom(code, getBrowserId()).then((result) => {
      if (cancelled) return;
      if (result.ok) setEntry(result.entry);
      else if (result.code === "not_in_room") router.replace(`/?code=${encodeURIComponent(code)}`);
      else setError(errorText(result.code));
    });
    return () => {
      cancelled = true;
    };
  }, [code, router]);

  if (error) {
    return (
      <main>
        <p className={styles.message} role="alert">
          {error}
        </p>
        <Link href="/">{texts.room.backHome}</Link>
      </main>
    );
  }

  if (!entry) {
    return (
      <main>
        <p aria-busy="true">{texts.room.loading}</p>
      </main>
    );
  }

  return (
    <main>
      <h1>{texts.room.heading}</h1>
      <section className={styles.panel} aria-labelledby="room-code-label">
        <p id="room-code-label">{texts.room.codeLabel}</p>
        <p className={styles.roomCode} dir="ltr">
          {entry.room.code}
        </p>
        <p className={styles.hint}>{texts.room.shareHint}</p>
      </section>
      <section className={styles.panel} aria-labelledby="players-heading">
        <h2 id="players-heading">{texts.room.playersHeading}</h2>
        <ul className={styles.players}>
          {entry.room.players.map((p) => (
            <li key={p.id}>
              {p.nickname} {p.id === entry.player.id && <span className={styles.hint}>{texts.room.you}</span>}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
