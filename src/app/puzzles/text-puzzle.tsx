"use client";

import { useState, type FormEvent } from "react";
import { MAX_ANSWER_LENGTH, type TextPuzzleView } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./puzzles.module.css";
import type { PuzzleProps } from "./types";

/** A typing puzzle: one text field. The server checks the answer; the field keeps it for a retry. */
export function TextPuzzle({ submit }: PuzzleProps<TextPuzzleView>) {
  const [answer, setAnswer] = useState("");

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (answer.trim() !== "") submit(answer);
  }

  return (
    <form className={styles.answerForm} onSubmit={onSubmit}>
      <label className={styles.field}>
        <span>{texts.puzzle.answerLabel}</span>
        <input
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          maxLength={MAX_ANSWER_LENGTH}
          autoComplete="off"
          autoFocus
          aria-describedby="answer-hint"
        />
      </label>
      <p id="answer-hint" className={styles.hint}>
        {texts.puzzle.answerHint}
      </p>
      <button type="submit" className="primary" disabled={answer.trim() === ""}>
        {texts.puzzle.submit}
      </button>
    </form>
  );
}
