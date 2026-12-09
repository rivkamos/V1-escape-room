"use client";

import { useId } from "react";
import type { PuzzleState } from "../../client/use-puzzle";
import type { WsMessage } from "../../client/socket";
import type { PuzzleAnswerFrame } from "../../shared/puzzles";
import { errorText, texts } from "../../texts";
import { PuzzleInteraction } from ".";
import styles from "./puzzles.module.css";

interface PuzzlePanelProps {
  state: PuzzleState;
  send(message: WsMessage): void;
  /** Called after an answer is sent (`usePuzzle().answerSent`). */
  onAnswerSent(): void;
  connected: boolean;
}

/**
 * The room's current puzzle (S05 puzzle area): its title and question, the component for its type,
 * and this player's last verdict, shown privately right under the answer control.
 */
export function PuzzlePanel({ state, send, onAnswerSent, connected }: PuzzlePanelProps) {
  const feedbackId = useId();
  if (state.kind === "loading") return null;
  const { puzzle, feedback, error, checking } = state;

  if (!puzzle) {
    return (
      <section className={`panel ${styles.puzzle}`}>
        <p className={styles.hint}>{texts.puzzle.noPuzzle}</p>
      </section>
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

  const message = error ? errorText(error) : feedback ? texts.puzzle[feedback] : "";
  const tone =
    error || feedback === "wrong" ? `error-text ${styles.wrong}` : feedback ? `success-text ${styles.correct}` : "";

  return (
    <section className={`panel ${styles.puzzle}`} aria-labelledby="puzzle-title">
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
  );
}
