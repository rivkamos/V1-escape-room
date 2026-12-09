"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { InteractivePuzzleView } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./safe-puzzle.module.css";
import type { PuzzleProps } from "./types";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "reset", "0", "delete"] as const;
const DIAL_DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * A safe (07e): a brass door with a dial, a code display of `codeLength` places and a big keypad
 * (digits, delete, reset) with one main action, "open". Physical keyboard: digits type, Backspace
 * deletes, Escape resets, Enter opens, while the focus is anywhere in the safe. The dial is decoration:
 * it turns to the last digit entered. Only the server
 * knows the code: the door opens (animation) only after its `correct` verdict. A wrong code keeps
 * the draft so it can be fixed.
 */
export function SafePuzzle({ puzzle, submit, feedback, checking, connected, feedbackId }: PuzzleProps<InteractivePuzzleView>) {
  const { codeLength } = puzzle;
  const [code, setCode] = useState("");
  /** The code last sent, to mark the display wrong only until the player changes it. */
  const [sent, setSent] = useState<string | null>(null);
  const display = useRef<HTMLDivElement>(null);
  const instructionsId = useId();
  const solved = feedback === "correct";
  const locked = solved || checking;
  const complete = code.length === codeLength;
  const canOpen = complete && !locked && connected;
  const lastDigit = code === "" ? 0 : Number(code[code.length - 1]);

  useEffect(() => {
    // Typing works at once, like the typing puzzle field, unless the player is busy elsewhere
    // (e.g. typing in the chat when the room moves on to the safe).
    const active = document.activeElement;
    if (!active || active === document.body) display.current?.focus();
  }, []);

  useEffect(() => {
    // The keypad is disabled while checking, so focus may have left the safe.
    if (feedback === "wrong") display.current?.focus();
  }, [feedback]);

  function press(key: (typeof KEYS)[number]) {
    if (locked) return;
    if (key === "delete") setCode((c) => c.slice(0, -1));
    else if (key === "reset") setCode("");
    else setCode((c) => (c.length < codeLength ? c + key : c));
  }

  function open() {
    if (!canOpen) return;
    setSent(code);
    submit(code);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const onButton = event.target instanceof HTMLButtonElement;
    if (/^[0-9]$/.test(event.key)) press(event.key as (typeof KEYS)[number]);
    else if (event.key === "Backspace") press("delete");
    else if (event.key === "Escape") press("reset");
    else if (event.key === "Enter" && !onButton) open();
    else return;
    event.preventDefault();
  }

  return (
    <div
      role="group"
      aria-label={texts.safe.region}
      aria-describedby={instructionsId}
      className={`${styles.safe} ${solved ? styles.opened : ""}`}
      onKeyDown={onKeyDown}
    >
      <p id={instructionsId} className={styles.instructions}>
        {texts.safe.instructions}
      </p>

      <div className={styles.door}>
        <svg className={styles.dial} viewBox="-60 -60 120 120" aria-hidden="true" focusable="false">
          <circle className={styles.dialRim} r="56" />
          <g className={styles.dialFace} style={{ "--dial-angle": `${-lastDigit * 36}deg` } as CSSProperties}>
            <circle className={styles.dialPlate} r="48" />
            {DIAL_DIGITS.map((d, i) => {
              const angle = (i * 36 - 90) * (Math.PI / 180);
              return (
                <g key={d}>
                  <line
                    className={styles.dialTick}
                    x1={Math.cos(angle) * 46}
                    y1={Math.sin(angle) * 46}
                    x2={Math.cos(angle) * 40}
                    y2={Math.sin(angle) * 40}
                  />
                  <text className={styles.dialDigit} x={Math.cos(angle) * 31} y={Math.sin(angle) * 31}>
                    {d}
                  </text>
                </g>
              );
            })}
            <circle className={styles.dialHub} r="14" />
            <rect className={styles.dialGrip} x="-3" y="-14" width="6" height="28" rx="2" />
          </g>
          <path className={styles.dialPointer} d="M -5 -60 L 5 -60 L 0 -50 Z" />
        </svg>

        <div className={styles.controls}>
          <div
            ref={display}
            className={`${styles.display} ${feedback === "wrong" && code === sent ? styles.displayWrong : ""}`}
            tabIndex={0}
            aria-describedby={`${instructionsId} ${feedbackId}`}
          >
            <span className="visually-hidden" role="status">
              {texts.safe.display(code, codeLength)}
            </span>
            <span className={`ltr ${styles.slots}`} aria-hidden="true">
              {Array.from({ length: codeLength }, (_, i) => (
                <span key={i} className={`${styles.slot} ${i === code.length && !locked ? styles.slotNext : ""}`}>
                  {code[i] ?? ""}
                </span>
              ))}
            </span>
          </div>

          <div role="group" aria-label={texts.safe.keypad} className={`ltr ${styles.keypad}`}>
            {KEYS.map((key) => {
              const label = key === "delete" ? texts.safe.delete : key === "reset" ? texts.safe.reset : key;
              const ariaLabel =
                key === "delete" ? texts.safe.deleteLabel : key === "reset" ? texts.safe.resetLabel : undefined;
              return (
                <button
                  key={key}
                  type="button"
                  className={key === "delete" || key === "reset" ? styles.actionKey : styles.digitKey}
                  aria-label={ariaLabel}
                  disabled={locked}
                  onClick={() => press(key)}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button type="button" className={`primary ${styles.open}`} disabled={!canOpen} aria-busy={checking} onClick={open}>
            {checking ? texts.puzzle.checking : texts.safe.open}
          </button>
        </div>
      </div>
    </div>
  );
}
