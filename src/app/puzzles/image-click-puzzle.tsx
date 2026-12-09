"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { ImageClickPuzzleView, ImageClickRegion } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./puzzles.module.css";
import type { PuzzleProps } from "./types";

const t = texts.imageClick;

/**
 * Clicking objects in a picture (07, HotspotScene): subtle hit areas over the picture, and the same
 * objects as a list of toggle buttons, the keyboard and screen-reader way to pick them. Every object
 * looks and reads the same; which ones are right is known only to the server. Picking an object
 * shows what it hides (its `reveal`). The player picks `select` objects, then checks. A wrong pick
 * keeps the selection for another try.
 */
export function ImageClickPuzzle({ puzzle, submit, feedback, checking, connected, feedbackId }: PuzzleProps<ImageClickPuzzleView>) {
  const [picked, setPicked] = useState<string[]>([]);
  const [discovered, setDiscovered] = useState<string[]>([]);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const instructionId = useId();
  const countId = useId();
  const solved = feedback === "correct";
  const canSubmit = picked.length === puzzle.select && !checking && !solved && connected;

  useEffect(() => {
    // The check button is disabled while checking, so focus may have left the objects: put it back
    // on the first picked one, for another try.
    if (feedback !== "wrong") return;
    const objects = list.current;
    (objects?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? objects?.querySelector("button"))?.focus();
  }, [feedback]);

  // While checking, the picks stay as sent, so the verdict is about what the player sees.
  const locked = solved || checking;

  function toggle(id: string) {
    if (locked) return;
    setPicked((current) => {
      if (current.includes(id)) return current.filter((p) => p !== id);
      if (puzzle.select === 1) return [id];
      // Already enough: the player unpicks one first (the count says so).
      return current.length >= puzzle.select ? current : [...current, id];
    });
    setDiscovered((current) => (current.includes(id) ? current : [...current, id]));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) submit(picked);
  }

  const byId = new Map(puzzle.regions.map((r) => [r.id, r]));
  const discoveries = discovered.map((id) => byId.get(id)).filter((r): r is ImageClickRegion => !!r?.reveal);

  return (
    <form className={styles.answerForm} onSubmit={onSubmit}>
      <p id={instructionId} className={styles.hint}>
        {t.instruction(puzzle.select)}
      </p>
      <div
        className={styles.sceneImage}
        style={{ backgroundImage: `url("${puzzle.image}")` }}
        role="img"
        aria-label={puzzle.imageAlt || t.sceneLabel}
      >
        {/* Mouse targets. The list below is the same choice for keyboard and screen readers. */}
        {puzzle.regions.map((region) => {
          const isPicked = picked.includes(region.id);
          return (
            <button
              key={region.id}
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              title={region.label}
              className={[
                styles.hotspot,
                isPicked ? styles.picked : "",
                highlighted === region.id ? styles.highlighted : "",
                solved && isPicked ? styles.solved : "",
              ].join(" ")}
              style={hotspotPosition(region)}
              disabled={locked}
              // Mouse only: keep the focus where it is, not on this hidden button.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => toggle(region.id)}
              onMouseEnter={() => setHighlighted(region.id)}
              onMouseLeave={() => setHighlighted(null)}
            >
              {isPicked && <span className={styles.hotspotMark}>{t.pickedMark}</span>}
            </button>
          );
        })}
      </div>

      <div
        ref={list}
        className={styles.objectList}
        role="group"
        aria-label={t.listLabel}
        aria-describedby={`${instructionId} ${feedbackId}`}
      >
        {puzzle.regions.map((region) => {
          const isPicked = picked.includes(region.id);
          return (
            <button
              key={region.id}
              type="button"
              aria-pressed={isPicked}
              className={`${styles.objectButton} ${highlighted === region.id ? styles.highlighted : ""} ${
                solved && isPicked ? styles.solved : ""
              }`}
              // aria-disabled, not disabled: the focus stays on the list while checking.
              aria-disabled={locked}
              onClick={() => toggle(region.id)}
              onMouseEnter={() => setHighlighted(region.id)}
              onMouseLeave={() => setHighlighted(null)}
              onFocus={() => setHighlighted(region.id)}
              onBlur={() => setHighlighted(null)}
            >
              <span className={styles.objectMark} aria-hidden="true">
                {isPicked ? t.pickedMark : ""}
              </span>
              {region.label}
            </button>
          );
        })}
      </div>

      {discoveries.length > 0 && (
        <section className={styles.discoveries} aria-label={t.discoveredHeading}>
          <h3 className={styles.label}>{t.discoveredHeading}</h3>
          <ul>
            {discoveries.map((region) => (
              <li key={region.id}>
                <strong>{region.label}:</strong> {region.reveal}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={styles.answerRow}>
        <p id={countId} className={styles.pickedCount} aria-live="polite">
          {t.picked(picked.length, puzzle.select)}
        </p>
        <button
          type="submit"
          className={`primary ${styles.check}`}
          disabled={!canSubmit}
          aria-busy={checking}
          aria-describedby={`${countId} ${feedbackId}`}
        >
          {checking ? texts.puzzle.checking : texts.puzzle.submit}
        </button>
      </div>
    </form>
  );
}

/**
 * Centre of the region, as percentages of the picture. The hotspot grows around it to at least 44px
 * and stays whole inside the picture.
 */
function hotspotPosition(region: ImageClickRegion): CSSProperties {
  const edge = "calc(var(--control-min) / 2)";
  const far = "calc(100% - var(--control-min) / 2)";
  return {
    insetInlineStart: `clamp(${edge}, ${region.x + region.width / 2}%, ${far})`,
    insetBlockStart: `clamp(${edge}, ${region.y + region.height / 2}%, ${far})`,
    inlineSize: `${region.width}%`,
    blockSize: `${region.height}%`,
  };
}
