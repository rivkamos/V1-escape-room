"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { WsMessage } from "../../../client/socket";
import { usePuzzle } from "../../../client/use-puzzle";
import { useHints } from "../../../client/use-hints";
import { routeZone, useJourney } from "../../../client/use-journey";
import { useRoom } from "../../../client/use-room";
import { backgroundFor, useBackgrounds, useSceneBackground } from "../../../client/use-backgrounds";
import { MAX_PLAYERS } from "../../../shared/rooms";
import { errorText, texts } from "../../../texts";
import { PuzzlePanel } from "../../puzzles/puzzle-panel";
import styles from "../../rooms.module.css";
import { ChatPanel, useChat } from "./chat-panel";
import { HintPanel } from "./hint-panel";
import { GameTimer } from "./game-timer";
import timerStyles from "./game-timer.module.css";
import { EndScreen, ExitGate, JourneyMap, StoryIntro, ZoneName, ZoneTransitionLayer } from "./journey";
import journeyStyles from "./journey.module.css";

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
  const hints = useHints();
  const { onMessage: chatMessage } = chat;
  const { handleMessage: puzzleMessage } = puzzle;
  const { onMessage: hintMessage } = hints;
  const backgrounds = useBackgrounds();
  const { handleMessage: backgroundsMessage } = backgrounds;
  const journey = useJourney();
  const { handleMessage: journeyMessage } = journey;
  // Every panel sees every frame and keeps only its own types.
  const onMessage = useCallback(
    (message: WsMessage) => {
      chatMessage(message);
      puzzleMessage(message);
      hintMessage(message);
      backgroundsMessage(message);
      journeyMessage(message);
    },
    [chatMessage, puzzleMessage, hintMessage, backgroundsMessage, journeyMessage],
  );
  const { connection, send } = useRoom(code, onMessage);
  // Before the journey starts, the story intro stands on the cave entrance (S04, issue #13).
  const beforeStart =
    connection.kind !== "ready" ||
    (connection.entry.room.status === "open" && connection.entry.room.clock.startedAt === null);
  // The room shows the current puzzle's background (its own, else its zone's: the exit puzzle stands in
  // Jerusalem, the route's end); the cave before one.
  const scenePuzzle = puzzle.state.kind === "ready" ? puzzle.state.puzzle : null;
  useSceneBackground(
    backgroundFor(backgrounds.backgrounds, !beforeStart && scenePuzzle ? { id: scenePuzzle.id, zone: routeZone(scenePuzzle) } : null),
  );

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
  // Before anyone starts the journey, the start button stands where the puzzle will be (issue #6).
  const notStarted = entry.room.status === "open" && entry.room.clock.startedAt === null;
  // The journey (issue #13): where the room is on the route, the exit gate and the end screen.
  const finished = entry.room.status === "finished";
  const current = puzzle.state.kind === "ready" ? puzzle.state.puzzle : null;
  const zone = current ? routeZone(current) : null;
  const summary = finished ? journey.summary : null;

  return (
    <main className={styles.room}>
      <header className={`${timerStyles.header} ${journeyStyles.header}`}>
        <ZoneName zone={notStarted ? null : zone} />
        <GameTimer clock={entry.room.clock} />
        <span aria-hidden="true" />
      </header>
      {!notStarted && <JourneyMap zone={zone} finished={finished} progress={puzzle.progression.progress} />}
      <div className={styles.lobby}>
        <h1>{texts.room.heading}</h1>
        {status !== "connected" && (
          <p className={styles.connection} role="status">
            {texts.room.reconnecting}
          </p>
        )}

        <section className="panel" aria-labelledby="room-code-label">
          <p id="room-code-label" className={styles.codeLabel}>
            {texts.room.codeLabel}
          </p>
          <div className={styles.codeRow}>
            <p className={`${styles.roomCode} ltr`} dir="ltr">
              {entry.room.code}
            </p>
            <CopyCode code={entry.room.code} />
          </div>
          <p className={styles.shareHint}>{texts.room.shareHint}</p>
        </section>

        {current?.exit && !notStarted && !summary && <ExitGate />}
        {notStarted ? (
          <StoryIntro send={send} connected={status === "connected"} />
        ) : summary ? (
          <EndScreen summary={summary} />
        ) : (
          <PuzzlePanel
            state={puzzle.state}
            send={send}
            onAnswerSent={puzzle.answerSent}
            connected={status === "connected"}
            progression={puzzle.progression}
          />
        )}

        {!notStarted && !summary && puzzle.state.kind === "ready" && puzzle.state.puzzle && (
          <HintPanel hints={hints} puzzleId={puzzle.state.puzzle.id} connected={status === "connected"} send={send} />
        )}

        <section className="panel" aria-labelledby="players-heading">
          <header className={styles.playersHeader}>
            <h2 id="players-heading">{texts.room.playersHeading}</h2>
            <span className={styles.counter}>{texts.room.playerCount(players.length, MAX_PLAYERS)}</span>
          </header>
          <ul className={styles.players} aria-live="polite">
            {players.map((p) => (
              <li key={p.id} className={p.online ? undefined : styles.offline}>
                <bdi>{p.nickname}</bdi>
                {p.id === entry.player.id && <span className={styles.tag}>{texts.room.you}</span>}
                {!p.online && <span className={styles.tag}>{texts.room.offline}</span>}
              </li>
            ))}
          </ul>
        </section>

        <Link className={`button ${styles.leave}`} href="/">
          {texts.room.leave}
        </Link>
      </div>

      <ChatPanel chat={chat} playerId={entry.player.id} connected={status === "connected"} send={send} />
      <ZoneTransitionLayer transition={journey.transition} progress={puzzle.progression.progress} onDone={journey.endTransition} />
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
