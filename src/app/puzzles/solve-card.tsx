"use client";

import { useId } from "react";
import type { SolveView } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./puzzles.module.css";

interface SolveCardProps {
  solve: SolveView;
  /** The solve just happened while this page watched: play the unlock animation. */
  live: boolean;
  onClose(): void;
}

/**
 * Solved puzzle feedback and learning (S06): a short padlock-opening animation, who solved the
 * puzzle, and a short knowledge card with the explanation and its sources. Non-blocking: the next
 * puzzle is already open below it, and the card stays until the player closes it or the next solve.
 * The solver is announced by the puzzle panel's live region, which exists before the card mounts.
 */
export function SolveCard({ solve, live, onClose }: SolveCardProps) {
  const headingId = useId();
  return (
    <section className={`panel ${styles.solveCard}`} aria-labelledby={headingId}>
      <div className={styles.solveHeader}>
        <UnlockIcon live={live} />
        <p className={`${styles.solvedBy} success-text`}>
          {texts.puzzle.solvedBy} <bdi>{solve.solvedBy.nickname}</bdi>
        </p>
      </div>
      <h3 id={headingId} className={styles.knowledgeTitle}>
        <span className={styles.knowledgeLabel}>{texts.puzzle.knowledgeLabel}</span> {solve.title}
      </h3>
      {solve.explanation && <p className={styles.explanation}>{solve.explanation}</p>}
      {solve.sources && (
        <p className={styles.sources}>
          {texts.puzzle.sourcesLabel} {solve.sources}
        </p>
      )}
      <button type="button" className={styles.closeCard} onClick={onClose}>
        {texts.puzzle.closeCard}
      </button>
    </section>
  );
}

/** A padlock whose shackle lifts open (once, when `live`); drawn open and still otherwise and under reduced motion. */
function UnlockIcon({ live }: { live: boolean }) {
  return (
    <svg
      className={`${styles.lock} ${live ? styles.lockLive : ""}`}
      viewBox="0 0 32 32"
      width="40"
      height="40"
      aria-hidden="true"
      focusable="false"
    >
      <path className={styles.shackle} d="M10 15V10a6 6 0 0 1 12 0v5" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <rect x="6" y="14" width="20" height="14" rx="3" fill="currentColor" />
      <circle className={styles.keyhole} cx="16" cy="21" r="2" />
    </svg>
  );
}
