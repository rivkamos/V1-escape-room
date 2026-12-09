"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { WsMessage } from "../../../client/socket";
import type { HintsState } from "../../../client/use-hints";
import { HINT_LEVELS, type HintLevel, type HintRequestFrame } from "../../../shared/hints";
import { errorText, texts } from "../../../texts";
import styles from "./hint-panel.module.css";

/**
 * Hints for the room's current puzzle (UI-UX-SPEC ch. 07): three levels that open in order, small
 * hint, big hint, full solution, with an inline (non-modal) confirmation before the full solution.
 * An opened hint is shown to everyone in the room with who opened it. Only the next level has a
 * button; the ones after it say what unlocks them. New hints are announced in a polite live region.
 * When the server opens the small hint by itself (issue #8), a gentle notice says so above the levels
 * until dismissed: no modal, no focus change (the live region already announces it).
 */
export function HintPanel({
  hints: state,
  puzzleId,
  connected,
  send,
}: {
  hints: HintsState;
  /** The room's current puzzle. */
  puzzleId: string;
  connected: boolean;
  send(message: WsMessage): void;
}) {
  /** The puzzle whose full solution this player is about to confirm, or null. */
  const [confirmingFor, setConfirmingFor] = useState<string | null>(null);
  /** The automatic hint whose notice this player dismissed (its puzzle and time), or null. */
  const [dismissedAuto, setDismissedAuto] = useState<string | null>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const { hints, pending, error, latest, requested } = state;

  const opened = new Map(hints.filter((h) => h.puzzleId === puzzleId).map((h) => [h.level, h]));
  const next = HINT_LEVELS.find((level) => !opened.has(level)) ?? null;

  // A new puzzle, or the solution opened by someone else, ends a confirmation in progress.
  const confirming = confirmingFor === puzzleId && next === 3;
  useEffect(() => {
    if (confirming) confirmButton.current?.focus();
  }, [confirming]);

  function request(level: HintLevel) {
    const frame: HintRequestFrame = { type: "hint_request", puzzleId, level };
    send(frame);
    requested(level, puzzleId);
    setConfirmingFor(null);
  }

  function cancel() {
    setConfirmingFor(null);
    // Back to the button that started it, once it renders again.
    requestAnimationFrame(() => openButton.current?.focus());
  }

  function onConfirmKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  }

  const autoKey =
    latest?.source === "auto" && latest.puzzleId === puzzleId ? `${latest.puzzleId}@${latest.openedAt}` : null;
  const showAutoNotice = autoKey !== null && autoKey !== dismissedAuto;

  const announcement =
    latest && latest.puzzleId === puzzleId
      ? texts.hints.announce(
          texts.hints.levels[latest.level - 1]!,
          latest.source === "auto" ? null : (latest.openedBy?.nickname ?? texts.chat.unknownPlayer),
        )
      : "";

  return (
    <section className={`panel ${styles.hints}`} aria-labelledby="hints-heading">
      <h2 id="hints-heading" className={styles.heading}>
        {texts.hints.heading}
      </h2>
      <p className={styles.intro}>{texts.hints.intro}</p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
      {showAutoNotice && (
        <div className={styles.autoNotice}>
          <svg className={styles.autoIcon} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
            <path
              d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <p id="auto-hint-notice" className={styles.autoText}>
            {texts.hints.autoNotice}
          </p>
          <button
            type="button"
            className={styles.autoDismiss}
            aria-describedby="auto-hint-notice"
            onClick={() => setDismissedAuto(autoKey)}
          >
            {texts.hints.autoNoticeDismiss}
          </button>
        </div>
      )}
      <ol className={styles.levels}>
        {HINT_LEVELS.map((level) => {
          const hint = opened.get(level);
          const label = texts.hints.levels[level - 1];
          // A request sent just as the connection dropped is lost: stop waiting (the rejoin re-sends the hints).
          const loading = connected && pending === level;
          return (
            <li key={level} className={`${styles.level} ${hint ? styles.open : ""}`}>
              <h3 className={styles.levelLabel}>
                <span className={styles.marker} aria-hidden="true">
                  {hint ? "✓" : level}
                </span>
                {label}
              </h3>
              {hint ? (
                <>
                  <p className={styles.text}>
                    <bdi>{hint.text}</bdi>
                  </p>
                  <p className={styles.by}>
                    {hint.source === "auto" ? (
                      texts.hints.openedAuto
                    ) : (
                      <>
                        {texts.hints.openedBy} <bdi>{hint.openedBy?.nickname ?? texts.chat.unknownPlayer}</bdi>
                      </>
                    )}
                  </p>
                </>
              ) : level === next ? (
                level === 3 && confirming ? (
                  <div className={styles.confirm} role="group" aria-labelledby="hint-confirm-question" onKeyDown={onConfirmKey}>
                    <p id="hint-confirm-question" className={styles.question}>
                      {texts.hints.confirmQuestion}
                    </p>
                    <div className={styles.confirmActions}>
                      <button ref={confirmButton} type="button" disabled={!connected} onClick={() => request(level)}>
                        {texts.hints.confirm}
                      </button>
                      <button type="button" onClick={cancel}>
                        {texts.hints.cancel}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    ref={openButton}
                    type="button"
                    className={styles.openButton}
                    disabled={!connected || loading}
                    aria-busy={loading || undefined}
                    onClick={() => (level === 3 ? setConfirmingFor(puzzleId) : request(level))}
                  >
                    {loading ? texts.hints.opening : texts.hints.open[level - 1]}
                  </button>
                )
              ) : (
                <p className={styles.locked}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
                    <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
                  </svg>
                  {texts.hints.locked[level - 1]}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {!connected && next !== null && <p className={styles.note}>{texts.hints.offline}</p>}
      {error && (
        <p className={`error-text ${styles.note}`} role="alert">
          {errorText(error)}
        </p>
      )}
    </section>
  );
}
