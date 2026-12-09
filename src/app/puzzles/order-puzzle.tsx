"use client";

import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import type { OrderPuzzleView } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./puzzles.module.css";
import type { PuzzleProps } from "./types";

/** Where a dragged item would land: a position in the player's order, or back among the unplaced items. */
type DropTarget = { list: "sequence"; at: number } | { list: "pool" } | null;

/**
 * An order puzzle (07c). The items start unplaced; the player builds their order in numbered slots,
 * either by dragging (handle, drop zones, a line where the item will land) or without a mouse: click
 * (or Enter on) an item to select it, then add it, move it up or down, or put it back with the
 * buttons. Checking is possible only once every item is placed. The order is a local draft until the
 * player checks it, and a wrong answer keeps it.
 *
 * Items are known by their index in `puzzle.items`, so two items with the same text stay apart.
 */
export function OrderPuzzle({ puzzle, submit, feedback, checking, connected, feedbackId }: PuzzleProps<OrderPuzzleView>) {
  const { items } = puzzle;
  const [sequence, setSequence] = useState<number[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);
  const [announcement, setAnnouncement] = useState("");
  const checkButton = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const statusId = useId();
  const poolLabelId = useId();
  const sequenceLabelId = useId();

  // The draft holds indexes into `items`: start over if the same puzzle comes back with other items.
  const itemsKey = items.join("\n");
  const [draftFor, setDraftFor] = useState(itemsKey);
  if (draftFor !== itemsKey) {
    setDraftFor(itemsKey);
    setSequence([]);
    setSelected(null);
  }

  const pool = items.map((_, id) => id).filter((id) => !sequence.includes(id));
  const solved = feedback === "correct";
  const locked = solved || checking;
  const complete = items.length > 0 && pool.length === 0;
  const canSubmit = complete && !checking && !solved && connected;
  const position = selected === null ? -1 : sequence.indexOf(selected);
  const selectedInPool = selected !== null && position === -1;

  useEffect(() => {
    if (feedback === "wrong") checkButton.current?.focus();
  }, [feedback]);

  /** Puts item `id` at slot `at` of the order (counted before the item leaves its old slot). */
  function place(id: number, at: number) {
    const from = sequence.indexOf(id);
    const next = sequence.filter((other) => other !== id);
    const to = Math.min(from !== -1 && from < at ? at - 1 : at, next.length);
    next.splice(to, 0, id);
    setSequence(next);
    setSelected(id);
    setAnnouncement(texts.puzzle.order.placed(items[id]!, to + 1, items.length));
  }

  function putBack(id: number) {
    setSequence(sequence.filter((other) => other !== id));
    setSelected(id);
    setAnnouncement(texts.puzzle.order.putBackDone(items[id]!));
  }

  function select(id: number) {
    const next = selected === id ? null : id;
    setSelected(next);
    setAnnouncement(next === null ? texts.puzzle.order.noneSelected : texts.puzzle.order.selected(items[id]!));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) submit(sequence.map((id) => items[id]));
  }

  // Drag and drop (HTML5). The keyboard path above does everything dragging does.
  function dragStart(event: DragEvent, id: number) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", items[id]!);
    setDragging(id);
  }
  function dragEnd() {
    setDragging(null);
    setDropTarget(null);
  }
  /** Over the order: the item lands before the first slot whose middle is below the pointer. */
  function dragOverSequence(event: DragEvent<HTMLOListElement>) {
    if (dragging === null) return;
    event.preventDefault();
    const slots = [...event.currentTarget.querySelectorAll<HTMLElement>(":scope > li[data-slot]")];
    const below = slots.findIndex((slot) => {
      const box = slot.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2;
    });
    const at = below === -1 ? sequence.length : below;
    if (dropTarget?.list !== "sequence" || dropTarget.at !== at) setDropTarget({ list: "sequence", at });
  }
  function dragOverPool(event: DragEvent) {
    if (dragging === null) return;
    event.preventDefault();
    if (dropTarget?.list !== "pool") setDropTarget({ list: "pool" });
  }
  function dragLeave(event: DragEvent) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
  }
  function drop(event: DragEvent) {
    event.preventDefault();
    if (dragging !== null && dropTarget?.list === "sequence") place(dragging, dropTarget.at);
    else if (dragging !== null && dropTarget?.list === "pool" && sequence.includes(dragging)) putBack(dragging);
    dragEnd();
  }

  /**
   * One item: the whole row is draggable, the handle is outside the button (Firefox does not start a
   * drag on a <button>), and the button selects the item for the keyboard path.
   */
  function itemRow(id: number, className: string, slot?: number) {
    return (
      <li
        key={id}
        className={`${styles.orderRow} ${className} ${dragging === id ? styles.dragging : ""}`}
        data-slot={slot === undefined ? undefined : ""}
        draggable={!locked}
        onDragStart={(event) => dragStart(event, id)}
        onDragEnd={dragEnd}
      >
        <span className={styles.dragHandle} aria-hidden="true" title={texts.puzzle.order.dragHandle}>
          ⋮⋮
        </span>
        <button
          type="button"
          className={styles.orderItem}
          aria-pressed={selected === id}
          disabled={locked}
          onClick={() => select(id)}
        >
          {slot !== undefined && (
            <span className={`${styles.slotNumber} ltr`} aria-hidden="true">
              {slot + 1}
            </span>
          )}
          <span className={styles.orderText}>{items[id]}</span>
        </button>
      </li>
    );
  }

  function toolButton(applies: boolean, action: () => void, label: string, arrow?: string) {
    const enabled = applies && !locked;
    return (
      <button type="button" aria-disabled={!enabled} onClick={() => enabled && action()}>
        {arrow && <span aria-hidden="true">{arrow} </span>}
        {label}
      </button>
    );
  }

  const sequenceDropEnd = dropTarget?.list === "sequence" && dropTarget.at === sequence.length;

  return (
    <form className={styles.answerForm} onSubmit={onSubmit}>
      <p id={hintId} className={styles.hint}>
        {texts.puzzle.order.hint}
      </p>
      <div className={styles.orderBoard}>
        <div className={styles.orderColumn}>
          <h3 id={poolLabelId} className={styles.label}>
            {texts.puzzle.order.poolLabel}
          </h3>
          <ul
            className={`${styles.orderList} ${dropTarget?.list === "pool" ? styles.dropHere : ""}`}
            aria-labelledby={poolLabelId}
            aria-describedby={hintId}
            onDragOver={dragOverPool}
            onDragLeave={dragLeave}
            onDrop={drop}
          >
            {pool.map((id) => itemRow(id, ""))}
            {pool.length === 0 && <li className={styles.emptyNote}>{texts.puzzle.order.poolEmpty}</li>}
          </ul>
        </div>
        <div className={styles.orderColumn}>
          <h3 id={sequenceLabelId} className={styles.label}>
            {texts.puzzle.order.sequenceLabel}
          </h3>
          <ol
            className={`${styles.orderList} ${sequenceDropEnd ? styles.dropAtEnd : ""}`}
            aria-labelledby={sequenceLabelId}
            aria-describedby={`${statusId} ${feedbackId}`}
            onDragOver={dragOverSequence}
            onDragLeave={dragLeave}
            onDrop={drop}
          >
            {sequence.map((id, index) => {
              const before = dropTarget?.list === "sequence" && dropTarget.at === index;
              return itemRow(id, `${before ? styles.dropBefore : ""} ${solved ? styles.solved : ""}`, index);
            })}
            {sequence.length === 0 && <li className={styles.emptyNote}>{texts.puzzle.order.sequenceEmpty}</li>}
          </ol>
        </div>
      </div>

      {/* aria-disabled, not disabled: a button that stops applying (e.g. "up" once the item is first) keeps the focus. */}
      <div className={styles.orderToolbar} role="group" aria-label={texts.puzzle.order.toolbar}>
        {toolButton(selectedInPool, () => place(selected!, sequence.length), texts.puzzle.order.place)}
        {toolButton(position > 0, () => place(selected!, position - 1), texts.puzzle.order.moveUp, "↑")}
        {toolButton(
          position !== -1 && position < sequence.length - 1,
          () => place(selected!, position + 2),
          texts.puzzle.order.moveDown,
          "↓",
        )}
        {toolButton(position !== -1, () => putBack(selected!), texts.puzzle.order.putBack)}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      <div className={styles.actionsRow}>
        <button
          ref={checkButton}
          type="submit"
          className={`primary ${styles.check}`}
          disabled={!canSubmit}
          aria-busy={checking}
          aria-describedby={statusId}
        >
          {checking ? texts.puzzle.checking : texts.puzzle.submit}
        </button>
        <p id={statusId} className={styles.hint}>
          {complete ? "" : texts.puzzle.order.remaining(pool.length)}
        </p>
      </div>
    </form>
  );
}
