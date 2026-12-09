"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { WsMessage } from "../../../client/socket";
import type { GameClockView, RoomStartFrame } from "../../../shared/rooms";
import { texts } from "../../../texts";
import styles from "./game-timer.module.css";

/**
 * The shared 45-minute clock (issue #6) in the game header (S05): it counts down from 45:00 by server
 * time, amber under 5 minutes, with clear words in the last minute (no blinking). After 0 the game goes
 * on: "הזמן הסתיים — אפשר להמשיך" and an overtime counter. Once the room got out, it shows the total
 * time and whether the room got out late.
 *
 * The server sends the clock in every room view (`room.clock`, measured at `serverNow`); this
 * component counts on from there with the browser's clock (the time since the view arrived, so the
 * browser's clock setting does not matter, and a laptop that slept catches up), so nothing is pushed every
 * second and each update only corrects by the network delay. Screen readers hear the timer only
 * when it crosses a threshold, never every second.
 */

const MINUTE = 60_000;
const WARNING_MS = 5 * MINUTE;

type Phase = "not_started" | "running" | "warning" | "last_minute" | "overtime" | "finished";

export function GameTimer({ clock }: { clock: GameClockView }) {
  const now = useSyncExternalStore(subscribeTicker, tickerNow, () => 0);
  const elapsed = elapsedAt(clock, now);
  const phase = phaseOf(clock, elapsed);

  // Announce a threshold once, when the clock crosses it here (not on joining in the middle of it).
  const [seenPhase, setSeenPhase] = useState(phase);
  const [announcement, setAnnouncement] = useState("");
  if (phase !== seenPhase) {
    setSeenPhase(phase);
    setAnnouncement(announcementFor(phase));
  }

  const remaining = elapsed === null ? clock.durationMs : clock.durationMs - elapsed;
  let label: string = texts.clock.label;
  let digits = formatDuration(Math.ceil(Math.max(0, remaining) / 1000));
  let note: string | null = null;
  if (phase === "not_started") note = texts.clock.notStarted;
  else if (phase === "warning") note = texts.clock.warning;
  else if (phase === "last_minute") note = texts.clock.lastMinute;
  else if (phase === "overtime") {
    label = texts.clock.overtimeLabel;
    digits = `+${formatDuration(Math.floor(-remaining / 1000))}`;
    note = texts.clock.timeUp;
  } else if (phase === "finished") {
    label = texts.clock.totalLabel;
    digits = formatDuration(Math.floor((elapsed ?? 0) / 1000));
    note = clock.late ? texts.clock.late : texts.clock.inTime;
  }

  return (
    <div className={styles.timer} data-phase={phase} data-late={clock.late || undefined}>
      <span className={styles.label}>{label}</span>
      <span role="timer" className={`${styles.digits} ltr`} dir="ltr">
        {digits}
      </span>
      {note && <span className={styles.note}>{note}</span>}
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

/**
 * Before the journey starts (S03): one primary action, "start the journey". Any player may press it,
 * also alone; the clock starts for everyone when the server confirms (`room_updated`), and this panel
 * then gives way to the puzzle.
 * The story intro (S04, issue #13) is this panel with its own heading, story text and button label.
 */
export function StartPanel({
  send,
  connected,
  heading = texts.clock.startHeading,
  children = <p>{texts.clock.startNote}</p>,
  startLabel = texts.clock.start,
  startingLabel = texts.clock.starting,
  className,
}: {
  send(message: WsMessage): void;
  connected: boolean;
  heading?: string;
  /** Shown between the heading and the button. */
  children?: ReactNode;
  startLabel?: string;
  startingLabel?: string;
  className?: string;
}) {
  const [pending, setPending] = useState(false);

  // The server's room_updated replaces this panel; if it never comes (connection lost), allow a retry.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setPending(false), 5000);
    return () => window.clearTimeout(timer);
  }, [pending]);

  function start() {
    const frame: RoomStartFrame = { type: "room_start" };
    send(frame);
    setPending(true);
  }

  return (
    <section className={`panel ${styles.start} ${className ?? ""}`} aria-labelledby="start-heading">
      <h2 id="start-heading">{heading}</h2>
      {children}
      <button
        type="button"
        className="primary"
        onClick={start}
        disabled={!connected || pending}
        aria-busy={pending || undefined}
      >
        {pending ? startingLabel : startLabel}
      </button>
    </section>
  );
}

/** Game time in ms at local time `now`: the server's measure plus the time since it arrived; stopped at the finish. */
function elapsedAt(clock: GameClockView, now: number): number | null {
  if (clock.elapsedMs === null) return null;
  if (clock.finishedAt !== null) return clock.elapsedMs;
  return clock.elapsedMs + Math.max(0, now - receivedAt(clock));
}

function phaseOf(clock: GameClockView, elapsed: number | null): Phase {
  if (clock.finishedAt !== null) return "finished";
  if (elapsed === null) return "not_started";
  const remaining = clock.durationMs - elapsed;
  // Like the server's `late`: exactly 45:00 is still in time.
  if (remaining < 0) return "overtime";
  if (remaining <= MINUTE) return "last_minute";
  if (remaining <= WARNING_MS) return "warning";
  return "running";
}

function announcementFor(phase: Phase): string {
  if (phase === "warning") return texts.clock.announceWarning;
  if (phase === "last_minute") return texts.clock.announceLastMinute;
  if (phase === "overtime") return texts.clock.announceTimeUp;
  return "";
}

/** "mm:ss" (minutes keep counting past 59: "75:12"). */
export function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** When each clock view arrived here, by the browser's clock (one entry per view object). Wall time, not performance.now(), which some browsers pause while the computer sleeps. */
const arrivals = new WeakMap<GameClockView, number>();
function receivedAt(clock: GameClockView): number {
  let at = arrivals.get(clock);
  if (at === undefined) {
    at = Date.now();
    arrivals.set(clock, at);
  }
  return at;
}

/** A shared ticker: the browser's time, a few times a second while a timer is on screen. */
let tickerTime = 0;
let ticker: number | undefined;
const tickerListeners = new Set<() => void>();

function subscribeTicker(listener: () => void): () => void {
  tickerListeners.add(listener);
  if (ticker === undefined) {
    tickerTime = Date.now();
    ticker = window.setInterval(() => {
      tickerTime = Date.now();
      for (const l of tickerListeners) l();
    }, 250);
  }
  return () => {
    tickerListeners.delete(listener);
    if (tickerListeners.size === 0 && ticker !== undefined) {
      window.clearInterval(ticker);
      ticker = undefined;
    }
  };
}

function tickerNow(): number {
  return tickerTime;
}
