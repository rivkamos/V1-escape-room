"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { WsMessage } from "../../../client/socket";
import { ZONE_COUNT, type ZoneTransition } from "../../../client/use-journey";
import type { JourneySummary } from "../../../shared/journey";
import type { ProgressView } from "../../../shared/puzzles";
import { texts } from "../../../texts";
import { formatDuration, StartPanel } from "./game-timer";
import styles from "./journey.module.css";

/**
 * The journey through the cave (issue #13): story intro (S04), header zone name and journey map
 * (S05), zone transition (S07), the exit gate (S08) and the end screen (S09).
 */

const t = texts.journey;

/** Zone `zone` (1-5)'s name. */
function zoneName(zone: number): string {
  return t.zoneNames[zone - 1] ?? "";
}

/**
 * S04: a short story on the cave-entrance image, then one primary action, "enter the cave", which
 * starts the journey and its clock for the whole room (the start panel of issue #6).
 */
export function StoryIntro({ send, connected }: { send(message: WsMessage): void; connected: boolean }) {
  return (
    <StartPanel
      send={send}
      connected={connected}
      heading={t.intro.heading}
      startLabel={t.intro.enter}
      startingLabel={t.intro.entering}
      className={styles.intro}
    >
      <div className={styles.story}>
        {t.intro.paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
    </StartPanel>
  );
}

/** The header's zone name (S05, inline start of the header). */
export function ZoneName({ zone }: { zone: number | null }) {
  return <p className={styles.zoneName}>{zone === null ? "" : t.zoneHeading(zone, zoneName(zone))}</p>;
}

type ZoneState = "done" | "current" | "locked";

/**
 * The journey map (S05, 72px row): the five zones from right to left (reading order in RTL); done
 * ones with a check mark, the current one framed, later ones locked. Then "חידה X מתוך N".
 * `zone` is the current route zone; null when none (all done once `finished`).
 */
export function JourneyMap({ zone, finished, progress }: { zone: number | null; finished: boolean; progress: ProgressView | null }) {
  const stateOf = (z: number): ZoneState =>
    finished || (zone !== null && z < zone) ? "done" : z === zone ? "current" : "locked";
  const stateText: Record<ZoneState, string> = { done: t.map.done, current: t.map.current, locked: t.map.locked };
  const total = progress?.total ?? 0;
  const solved = progress?.solved.length ?? 0;

  return (
    <nav className={styles.map} aria-label={t.map.label}>
      <ol className={styles.zones}>
        {Array.from({ length: ZONE_COUNT }, (_, i) => i + 1).map((z) => {
          const state = stateOf(z);
          return (
            <li
              key={z}
              className={styles.zone}
              data-state={state}
              aria-current={state === "current" ? "step" : undefined}
              aria-label={t.map.zone(z, zoneName(z), stateText[state])}
            >
              <ZoneSymbol zone={z} />
              <span className={styles.zoneLabel} aria-hidden="true">
                {zoneName(z)}
              </span>
              <span className={styles.zoneState} aria-hidden="true">
                {state === "done" ? <CheckIcon /> : state === "locked" ? <LockIcon /> : null}
              </span>
            </li>
          );
        })}
      </ol>
      {total > 0 && (
        <p className={styles.mapCounter}>{texts.puzzle.counter(finished ? total : Math.min(solved + 1, total), total)}</p>
      )}
    </nav>
  );
}

/**
 * S07: when the room moves into another zone, a short veil (`--motion-zone`, 800ms) over the new
 * scene with the zone's name and the progress so far. It never blocks: the puzzle below can be used at
 * once (no pointer events). Under reduced motion it is not shown at all (a static switch: the scene,
 * map and header change at once); the screen-reader announcement is the same either way.
 */
export function ZoneTransitionLayer({
  transition,
  progress,
  onDone,
}: {
  transition: ZoneTransition | null;
  progress: ProgressView | null;
  onDone(): void;
}) {
  const [announced, setAnnounced] = useState<{ key: number; text: string } | null>(null);
  if (transition && announced?.key !== transition.key) {
    setAnnounced({ key: transition.key, text: t.transition.announce(transition.zone, zoneName(transition.zone)) });
  }

  // The animation's end clears it; the timer also does under reduced motion, when it does not run.
  useEffect(() => {
    if (!transition) return;
    const timer = window.setTimeout(onDone, 900);
    return () => window.clearTimeout(timer);
  }, [transition, onDone]);

  return (
    <>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announced?.text ?? ""}
      </p>
      {transition && (
        <div key={transition.key} className={styles.transition} aria-hidden="true"
          onAnimationEnd={(e) => {
            // The veil's own animation, not its text's (whose end events bubble up here).
            if (e.target === e.currentTarget) onDone();
          }}
        >
          <div className={styles.transitionText}>
            <p className={styles.transitionZoneOf}>{t.transition.zoneOf(transition.zone, ZONE_COUNT)}</p>
            <p className={styles.transitionName}>{zoneName(transition.zone)}</p>
            <p className={styles.transitionLine}>{t.zoneLines[transition.zone - 1]}</p>
            {progress && progress.total > 0 && (
              <p className={styles.transitionProgress}>{t.transition.progress(progress.solved.length, progress.total)}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** S08: the exit puzzle stands before a big gate, marked as the last puzzle. The puzzle itself follows. */
export function ExitGate() {
  return (
    <section className={`panel ${styles.gate}`} aria-labelledby="exit-gate-heading">
      <GateIcon className={styles.gateIcon} />
      <div>
        <p className={styles.gateLabel}>{t.exit.label}</p>
        <h2 id="exit-gate-heading" className={styles.gateHeading}>
          {t.exit.heading}
        </h2>
        <p className={styles.gateNote}>{t.exit.note}</p>
      </div>
    </section>
  );
}

/**
 * S09: the room got out. "יצאתם מהמערה!" or "יצאתם באיחור", the total time, every puzzle with its
 * solver, the hints (manual and automatic apart). No ranking. One action: back to the opening screen.
 */
export function EndScreen({ summary }: { summary: JourneySummary }) {
  const { late, elapsedMs, solves, hints } = summary;
  return (
    <section className={`panel ${styles.end}`} aria-labelledby="end-heading">
      <GateIcon className={styles.endGate} open />
      <h2 id="end-heading" className={styles.endTitle} data-late={late || undefined} tabIndex={-1} ref={focusOnMount}>
        {late ? t.end.late : t.end.inTime}
      </h2>
      <p className={styles.endNote}>{late ? t.end.lateNote : t.end.inTimeNote}</p>

      <p className={styles.total}>
        <span className={styles.totalLabel}>{t.end.totalTime}</span>
        <span className={`${styles.totalDigits} ltr`} dir="ltr">
          {formatDuration(Math.floor(elapsedMs / 1000))}
        </span>
      </p>

      <EndPart heading={t.end.puzzlesHeading} id="end-puzzles">
        <ol className={styles.solves}>
          {solves.map((solve, i) => (
            <li key={solve.puzzleId}>
              <span className={styles.solveNumber}>{t.end.puzzle(i + 1)}</span>
              <span className={styles.solveTitle}>
                {solve.title}
                <span className={styles.solveZone}> · {zoneName(solve.zone)}</span>
              </span>
              <span className={styles.solver}>
                {t.end.solvedBy} <bdi>{solve.solvedBy.nickname}</bdi>
              </span>
            </li>
          ))}
        </ol>
      </EndPart>

      <EndPart heading={t.end.hintsHeading} id="end-hints">
        {hints.manual + hints.auto === 0 ? (
          <p className={styles.hintLine}>{t.end.noHints}</p>
        ) : (
          <ul className={styles.hints}>
            <li>{t.end.manualHints(hints.manual)}</li>
            <li>{t.end.autoHints(hints.auto)}</li>
          </ul>
        )}
      </EndPart>

      <Link className={`button primary ${styles.home}`} href="/">
        {t.end.backHome}
      </Link>
    </section>
  );
}

function EndPart({ heading, id, children }: { heading: string; id: string; children: ReactNode }) {
  return (
    <section className={styles.endPart} aria-labelledby={id}>
      <h3 id={id}>{heading}</h3>
      {children}
    </section>
  );
}

/** Moves focus to the end screen's title when it appears, so keyboard and screen-reader users land there. */
function focusOnMount(element: HTMLElement | null): void {
  element?.focus({ preventScroll: false });
}

// ---- Icons (decorative; the text next to them says the same) ----

function ZoneSymbol({ zone }: { zone: number }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg className={styles.symbol} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      {zone === 1 && (
        // An olive branch.
        <g {...common}>
          <path d="M6 26 C12 20 18 14 26 6" />
          <path d="M11 21 c-4 -1 -6 -4 -6 -7 c3 0 6 2 6 7 Z" />
          <path d="M16 16 c4 1 7 0 9 -3 c-3 -2 -7 -1 -9 3 Z" />
          <path d="M20 12 c-1 -4 0 -7 3 -8 c1 3 0 6 -3 8 Z" />
        </g>
      )}
      {zone === 2 && (
        // A stepped ziggurat.
        <g {...common}>
          <path d="M4 27 H28 M7 27 V21 H25 V27 M10 21 V15 H22 V21 M13 15 V9 H19 V15 M16 9 V5" />
        </g>
      )}
      {zone === 3 && (
        // A horseshoe arch with tiles.
        <g {...common}>
          <path d="M8 27 V14 a8 8 0 1 1 16 0 V27" />
          <path d="M11 27 V15 a5 5 0 1 1 10 0 V27" />
          <path d="M5 27 H27" />
        </g>
      )}
      {zone === 4 && (
        // An open book and a candle.
        <g {...common}>
          <path d="M4 12 C8 10 12 10 16 13 C20 10 24 10 28 12 V25 C24 23 20 23 16 26 C12 23 8 23 4 25 Z" />
          <path d="M16 13 V26" />
          <path d="M16 4 c-1.5 2 -1.5 3.5 0 4.5 c1.5 -1 1.5 -2.5 0 -4.5 Z" />
        </g>
      )}
      {zone === 5 && <GatePath />}
    </svg>
  );
}

function GatePath({ open = false }: { open?: boolean }) {
  return (
    <g fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
      <path d="M4 28 V12 L8 8 H24 L28 12 V28" />
      <path d="M9 28 V16 a7 7 0 0 1 14 0 V28" />
      {open ? (
        <>
          <path d="M9 28 L6 26 V15" />
          <path d="M23 28 L26 26 V15" />
        </>
      ) : (
        <path d="M16 9 V28" />
      )}
      <path d="M2 28 H30" />
    </g>
  );
}

function GateIcon({ className, open = false }: { className?: string; open?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <GatePath open={open} />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M3 8.5 L6.5 12 L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <rect x="3.5" y="7" width="9" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5.5 7 V5 a2.5 2.5 0 0 1 5 0 V7" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
