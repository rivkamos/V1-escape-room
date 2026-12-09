"use client";

import { useId } from "react";
import type { Progression, PuzzleState } from "../../client/use-puzzle";
import type { WsMessage } from "../../client/socket";
import type { PuzzleAnswerFrame } from "../../shared/puzzles";
import { errorText, texts } from "../../texts";
import { PuzzleInteraction } from ".";
import styles from "./puzzles.module.css";
import { SolveCard } from "./solve-card";

interface PuzzlePanelProps {
  state: PuzzleState;
  send(message: WsMessage): void;
  /** Called after an answer is sent (`usePuzzle().answerSent`). */
  onAnswerSent(): void;
  connected: boolean;
  /** The room's shared progress (`usePuzzle().progression`): counter, solve card, "already solved". */
  progression?: Progression;
}

/**
 * The room's current puzzle (S05 puzzle area): the puzzle counter, its title and question, the
 * component for its type, and this player's last verdict, shown privately right under the answer
 * control. Above it, the card of the latest solve (S06), which does not block the next puzzle.
 */
export function PuzzlePanel({ state, send, onAnswerSent, connected, progression }: PuzzlePanelProps) {
  const feedbackId = useId();
  if (state.kind === "loading") return null;
  const { puzzle, feedback, error, checking } = state;
  const progress = progression?.progress;
  const card = progression?.card;

  const solveArea = (
    <>
      {/* Exists before the card mounts, so screen readers announce each new solve once. */}
      <p className="visually-hidden" role="status" aria-live="polite">
        {card?.live ? `${texts.puzzle.solvedBy} ${card.solve.solvedBy.nickname}: ${card.solve.title}` : ""}
      </p>
      {card && progression && (
        <SolveCard key={card.solve.puzzleId} solve={card.solve} live={card.live} onClose={progression.closeCard} />
      )}
    </>
  );

  if (!puzzle) {
    return (
      <>
        {solveArea}
        <section className={`panel ${styles.puzzle}`}>
          <p className={progress?.finished ? `${styles.solvedBy} success-text` : styles.hint}>
            {progress?.finished ? texts.puzzle.finished : texts.puzzle.noPuzzle}
          </p>
        </section>
      </>
    );
  }

  const submit = (answer: unknown) => {
    const frame: PuzzleAnswerFrame = {
      type: "puzzle_answer",
      puzzleId: puzzle.id,
      answer,
    };
    send(frame);
    onAnswerSent();
  };

  const alreadySolved = progression?.alreadySolved ?? false;
  const message = error
    ? errorText(error)
    : feedback
      ? texts.puzzle[feedback]
      : alreadySolved
        ? texts.puzzle.alreadySolved
        : "";
  const tone =
    error || feedback === "wrong" ? `error-text ${styles.wrong}` : feedback ? `success-text ${styles.correct}` : "";

  return (
    <>
      {solveArea}
      <section className={`panel ${styles.puzzle}`} aria-labelledby="puzzle-title">
        {progress && progress.total > 0 && (
          <p className={styles.counter}>
            {texts.puzzle.counter(Math.min(progress.solved.length + 1, progress.total), progress.total)}
          </p>
        )}
        <h2 id="puzzle-title" className={styles.title}>
          {puzzle.title}
        </h2>
        <p className={styles.prompt}>{puzzle.prompt}</p>
        <PuzzleInteraction
          key={puzzle.id}
          puzzle={puzzle}
          submit={submit}
          feedback={feedback}
          checking={checking}
          connected={connected}
          feedbackId={feedbackId}
        />
        <p id={feedbackId} className={`${styles.feedback} ${tone}`} role="status" aria-live="polite">
          {message}
        </p>
      </section>
    </>
  );
}
