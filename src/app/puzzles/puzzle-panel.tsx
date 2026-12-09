"use client";

import type { PuzzleState } from "../../client/use-puzzle";
import type { WsMessage } from "../../client/socket";
import type { PuzzleAnswerFrame } from "../../shared/puzzles";
import { errorText, texts } from "../../texts";
import { PuzzleInteraction } from ".";
import styles from "./puzzles.module.css";

/** The room's current puzzle: its question, the component for its type, and the last verdict. */
export function PuzzlePanel({ state, send }: { state: PuzzleState; send(message: WsMessage): void }) {
  if (state.kind === "loading") return null;
  const { puzzle, feedback, error } = state;

  if (!puzzle) {
    return (
      <section className={`panel ${styles.puzzle}`}>
        <p className={styles.hint}>{texts.puzzle.noPuzzle}</p>
      </section>
    );
  }

  const submit = (answer: unknown) => {
    const frame: PuzzleAnswerFrame = { type: "puzzle_answer", puzzleId: puzzle.id, answer };
    send(frame);
  };

  return (
    <section className={`panel ${styles.puzzle}`} aria-labelledby="puzzle-title">
      <h2 id="puzzle-title">{puzzle.title}</h2>
      <p className={styles.prompt}>{puzzle.prompt}</p>
      <PuzzleInteraction key={puzzle.id} puzzle={puzzle} submit={submit} feedback={feedback} />
      <p className={`${styles.feedback} ${feedback ? styles[feedback] : ""}`} role="status" aria-live="assertive">
        {error ? errorText(error) : feedback === "correct" ? texts.puzzle.correct : feedback === "wrong" ? texts.puzzle.wrong : ""}
      </p>
    </section>
  );
}
