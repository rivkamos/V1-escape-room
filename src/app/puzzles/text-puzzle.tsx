"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MAX_ANSWER_LENGTH, type TextPuzzleView } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./puzzles.module.css";
import type { PuzzleProps } from "./types";

/**
 * A typing puzzle (07a): a labelled RTL field and a check button; Enter submits. The server checks
 * the answer. A wrong answer keeps the draft in the field and puts the focus back on it for another try.
 */
export function TextPuzzle({ submit, feedback, checking, connected, feedbackId }: PuzzleProps<TextPuzzleView>) {
  const [answer, setAnswer] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const hintId = useId();
  const solved = feedback === "correct";
  const blank = answer.trim() === "";
  const canSubmit = !blank && !checking && !solved && connected;

  useEffect(() => {
    // The check button is disabled while checking, so focus may have left the field.
    if (feedback === "wrong") input.current?.focus();
  }, [feedback]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) submit(answer);
  }

  return (
    <form className={styles.answerForm} onSubmit={onSubmit}>
      <label htmlFor={inputId} className={styles.label}>
        {texts.puzzle.answerLabel}
      </label>
      <p id={hintId} className={styles.hint}>
        {texts.puzzle.answerHint}
      </p>
      <div className={styles.answerRow}>
        <input
          ref={input}
          id={inputId}
          className={`${styles.answerInput} ${solved ? styles.solved : ""}`}
          dir="rtl"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          maxLength={MAX_ANSWER_LENGTH}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          readOnly={solved}
          aria-invalid={feedback === "wrong"}
          aria-describedby={`${hintId} ${feedbackId}`}
        />
        <button type="submit" className={`primary ${styles.check}`} disabled={!canSubmit} aria-busy={checking}>
          {checking ? texts.puzzle.checking : texts.puzzle.submit}
        </button>
      </div>
    </form>
  );
}
