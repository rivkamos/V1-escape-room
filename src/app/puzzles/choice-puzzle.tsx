"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ChoicePuzzleView } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./puzzles.module.css";
import type { PuzzleProps } from "./types";

/**
 * A choice puzzle (07b): large option cards in a radio group (arrow keys move between them, as in
 * any radio group) and an explicit confirm button. Nothing is sent until the player confirms. A wrong
 * answer keeps the choice and puts the focus back on it.
 */
export function ChoicePuzzle({ puzzle, submit, feedback, checking, connected, feedbackId }: PuzzleProps<ChoicePuzzleView>) {
  const [chosen, setChosen] = useState<number | null>(null);
  const group = useRef<HTMLFieldSetElement>(null);
  const name = useId();
  const hintId = useId();
  const solved = feedback === "correct";
  const canSubmit = chosen !== null && !checking && !solved && connected;

  useEffect(() => {
    if (feedback === "wrong") group.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
  }, [feedback]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) submit(puzzle.options[chosen]);
  }

  return (
    <form className={styles.answerForm} onSubmit={onSubmit}>
      <fieldset ref={group} className={styles.choiceGroup} aria-describedby={`${hintId} ${feedbackId}`} disabled={solved}>
        <legend className={styles.label}>{texts.puzzle.choice.legend}</legend>
        <p id={hintId} className={styles.hint}>
          {texts.puzzle.choice.hint}
        </p>
        <div className={styles.choiceCards}>
          {puzzle.options.map((option, index) => {
            const checked = chosen === index;
            return (
              <label
                key={index}
                className={`${styles.choiceCard} ${checked ? styles.chosen : ""} ${checked && solved ? styles.solved : ""}`}
              >
                <input
                  type="radio"
                  name={name}
                  value={index}
                  checked={checked}
                  onChange={() => setChosen(index)}
                />
                <span>{option}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className={styles.actionsRow}>
        <button type="submit" className={`primary ${styles.check}`} disabled={!canSubmit} aria-busy={checking}>
          {checking ? texts.puzzle.checking : texts.puzzle.choice.confirm}
        </button>
      </div>
    </form>
  );
}
