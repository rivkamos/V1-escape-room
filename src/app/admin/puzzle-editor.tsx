"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { savePuzzle, setPuzzleStatus } from "../../client/admin-api";
import type { AdminPuzzle } from "../../shared/admin";
import { PUZZLE_TYPES, type PuzzleType } from "../../shared/puzzles";
import { errorText, texts } from "../../texts";
import styles from "./admin.module.css";
import { StatusBadge } from "./status-badge";
import {
  emptyDraft,
  firstMissingHint,
  hasOwnEditor,
  toDraft,
  toInput,
  withType,
  type Draft,
  type DraftField,
} from "./draft";

/** Server error codes that point at one field: shown under it, and it gets the focus. */
const SERVER_ERROR_FIELD: Record<string, DraftField> = {
  invalid_accepted_answers: "answersText",
  invalid_puzzle_content: "contentJson",
  puzzle_hints_missing: "hintSmall",
};

/** Label and hint of the line editor (`answersText`) per type. */
const LINE_FIELDS: Record<PuzzleType, { label: string; hint: string }> = {
  text: { label: texts.admin.fields.answersText, hint: texts.admin.fields.answersTextHint },
  interactive: { label: texts.admin.fields.answersCodes, hint: texts.admin.fields.answersCodesHint },
  choice: { label: texts.admin.fields.answersChoice, hint: texts.admin.fields.answersChoiceHint },
  order: { label: texts.admin.fields.answersOrder, hint: texts.admin.fields.answersOrderHint },
  image_click: { label: texts.admin.fields.answersJson, hint: texts.admin.fields.answersJsonHint },
};

/** Field order on the page: the first field with an error gets the focus. */
const FIELD_ORDER: DraftField[] = [
  "zone",
  "order",
  "type",
  "title",
  "prompt",
  "optionsText",
  "answersText",
  "contentJson",
  "answersJson",
  "hintSmall",
  "hintBig",
  "hintSolution",
  "minutes",
  "explanation",
  "sources",
];

type Busy = null | "save" | "approve" | "reject";

/**
 * The puzzle editor: shared fields, then the type's own editor (typing: accepted spellings, one
 * per line; types without their own editor yet: their data and answers as JSON). Saving makes the
 * puzzle a draft; approving loads it into the game, rejecting takes it out.
 */
export function PuzzleEditor({
  puzzle: initial,
  resumeDraft,
  onSaved,
  onClose,
  onAuthError,
}: {
  puzzle: AdminPuzzle | null;
  /** Unsaved edits to bring back (after logging in again). */
  resumeDraft?: Draft;
  onSaved: (puzzle: AdminPuzzle) => void;
  onClose: () => void;
  /** True when `code` means the login is gone: the screen asks for the password, then reopens `resume`. */
  onAuthError: (code: string, resume: { puzzle: AdminPuzzle | null; draft: Draft }) => boolean;
}) {
  const t = texts.admin;
  const [puzzle, setPuzzle] = useState<AdminPuzzle | null>(initial);
  const [saved, setSaved] = useState<Draft>(() => (initial ? toDraft(initial) : emptyDraft()));
  const [draft, setDraft] = useState<Draft>(resumeDraft ?? saved);
  const [errors, setErrors] = useState<Partial<Record<DraftField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const form = useRef<HTMLFormElement>(null);

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const ownEditor = hasOwnEditor(draft.type);

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setMessage(null);
  }

  function focusField(field: DraftField) {
    form.current?.querySelector<HTMLElement>(`#field-${field}`)?.focus();
  }

  function showErrors(next: Partial<Record<DraftField, string>>) {
    setErrors(next);
    const first = FIELD_ORDER.find((f) => next[f]);
    if (first) focusField(first);
  }

  function fail(code: string) {
    setBusy(null);
    if (onAuthError(code, { puzzle, draft })) return;
    let field = SERVER_ERROR_FIELD[code];
    if (field === "answersText" && !ownEditor) field = "answersJson";
    // Line-edited types build their type data from the lines: point at the lines.
    if (field === "contentJson" && ownEditor) field = draft.type === "choice" ? "optionsText" : "answersText";
    if (field) showErrors({ [field]: errorText(code) });
    else setFormError(errorText(code));
  }

  /** Shows the server's copy, unless the admin typed on while the request ran (keep that). */
  function accept(next: AdminPuzzle, note: string, sent: Draft) {
    const nextDraft = toDraft(next);
    setPuzzle(next);
    setDraft((current) => (current === sent ? nextDraft : current));
    setSaved(nextDraft);
    setBusy(null);
    setMessage(note);
    onSaved(next);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    setMessage(null);
    const result = toInput(draft);
    if (!result.ok) return showErrors(result.errors);
    setErrors({});
    setBusy("save");
    const response = await savePuzzle(puzzle?.id ?? null, result.input);
    if (response.ok) accept(response.value, t.saved, draft);
    else fail(response.code);
  }

  async function changeStatus(action: "approve" | "reject") {
    if (busy || !puzzle) return;
    setFormError(null);
    setMessage(null);
    if (dirty) return setFormError(t.unsavedFirst);
    const missingHint = action === "approve" ? firstMissingHint(draft) : undefined;
    if (missingHint) return showErrors({ [missingHint]: t.errors.hintMissing });
    setErrors({});
    setBusy(action);
    const response = await setPuzzleStatus(puzzle.id, action);
    if (response.ok) accept(response.value, action === "approve" ? t.approved : t.rejected, draft);
    else fail(response.code);
  }

  function close() {
    if (dirty && !window.confirm(t.discardConfirm)) return;
    onClose();
  }

  const field = (name: DraftField, label: string, control: ReactNode, hint?: string) => (
    <Field name={name} label={label} hint={hint} error={errors[name]}>
      {control}
    </Field>
  );
  const describedBy = (name: DraftField, hint: boolean) =>
    [errors[name] && `error-${name}`, hint && `hint-${name}`].filter(Boolean).join(" ") || undefined;
  const text = (name: DraftField, opts: { rows?: number; hint?: boolean; ltr?: boolean } = {}) => {
    const common = {
      id: `field-${name}`,
      value: draft[name] as string,
      "aria-invalid": errors[name] ? true : undefined,
      "aria-describedby": describedBy(name, opts.hint ?? false),
      dir: opts.ltr ? "ltr" : undefined,
      className: opts.ltr ? styles.code : undefined,
      spellCheck: opts.ltr ? false : undefined,
    };
    return opts.rows ? (
      <textarea {...common} rows={opts.rows} onChange={(e) => set(name, e.target.value)} />
    ) : (
      <input {...common} onChange={(e) => set(name, e.target.value)} />
    );
  };

  return (
    <form
      ref={form}
      className={`panel ${styles.editor}`}
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="editor-heading"
    >
      <div className={styles.toolbar}>
        <h2 id="editor-heading">{puzzle ? t.editorEdit : t.editorNew}</h2>
        {puzzle && (
          <span className={styles.statusLine}>
            {t.statusNow} <StatusBadge status={puzzle.status} />
          </span>
        )}
        <button type="button" onClick={close}>
          {t.back}
        </button>
      </div>
      {puzzle?.status === "approved" && <p className={styles.notice}>{t.approvedEditWarning}</p>}
      {puzzle && !puzzle.playable && <p className={styles.notice}>{t.notPlayable}</p>}

      <div className={styles.grid3}>
        {field(
          "zone",
          t.fields.zone,
          <select id="field-zone" value={draft.zone} onChange={(e) => set("zone", e.target.value)}>
            {t.zoneNames.map((name, i) => (
              <option key={name} value={String(i + 1)}>
                {t.zoneHeading(i + 1, name)}
              </option>
            ))}
          </select>,
        )}
        {field("order", t.fields.order, text("order", { hint: true }), t.fields.orderHint)}
        {field(
          "type",
          t.fields.type,
          <select
            id="field-type"
            value={draft.type}
            onChange={(e) => {
              setDraft((d) => withType(d, e.target.value as PuzzleType));
              setErrors({});
            }}
          >
            {PUZZLE_TYPES.map((type) => (
              <option key={type} value={type}>
                {t.types[type]}
              </option>
            ))}
          </select>,
        )}
      </div>

      {field("title", t.fields.title, text("title"))}
      {field("prompt", t.fields.prompt, text("prompt", { rows: 4 }))}

      {draft.type === "choice" &&
        field("optionsText", t.fields.options, text("optionsText", { rows: 4, hint: true }), t.fields.optionsHint)}
      {ownEditor ? (
        field(
          "answersText",
          LINE_FIELDS[draft.type].label,
          text("answersText", { rows: 4, hint: true, ltr: draft.type === "interactive" }),
          LINE_FIELDS[draft.type].hint,
        )
      ) : (
        <>
          {field(
            "contentJson",
            t.fields.content,
            text("contentJson", { rows: 6, hint: true, ltr: true }),
            t.fields.contentHint,
          )}
          {field(
            "answersJson",
            t.fields.answersJson,
            text("answersJson", { rows: 4, hint: true, ltr: true }),
            t.fields.answersJsonHint,
          )}
        </>
      )}

      <fieldset className={styles.fieldset} aria-describedby="hints-note">
        <legend>{`${t.fields.hintSmall} · ${t.fields.hintBig} · ${t.fields.hintSolution}`}</legend>
        <small id="hints-note" className={styles.hint}>
          {t.fields.hintsHint}
        </small>
        {field("hintSmall", t.fields.hintSmall, text("hintSmall", { rows: 2 }))}
        {field("hintBig", t.fields.hintBig, text("hintBig", { rows: 2 }))}
        {field("hintSolution", t.fields.hintSolution, text("hintSolution", { rows: 2 }))}
      </fieldset>

      {field("minutes", t.fields.estimatedMinutes, text("minutes", { hint: true }), t.fields.estimatedHint)}
      {field("explanation", t.fields.explanation, text("explanation", { rows: 3 }))}
      {field("sources", t.fields.sources, text("sources", { rows: 2 }))}

      <label className={styles.checkbox}>
        <input type="checkbox" checked={draft.isExitPuzzle} onChange={(e) => set("isExitPuzzle", e.target.checked)} />
        {t.fields.exit}
      </label>

      {formError && (
        <p className={`${styles.fieldError} error-text`} role="alert">
          {formError}
        </p>
      )}
      <p className={`${styles.message} success-text`} role="status">
        {message}
      </p>

      <div className={styles.actions}>
        <button
          className="primary"
          type="submit"
          disabled={busy !== null || (puzzle !== null && !dirty)}
          aria-busy={busy === "save"}
        >
          {busy === "save" ? t.working : t.save}
        </button>
        {puzzle && (
          <>
            <button
              type="button"
              onClick={() => void changeStatus("approve")}
              disabled={busy !== null || puzzle.status === "approved"}
              aria-busy={busy === "approve"}
            >
              {t.approve}
            </button>
            <button
              type="button"
              onClick={() => void changeStatus("reject")}
              disabled={busy !== null || puzzle.status === "rejected"}
              aria-busy={busy === "reject"}
            >
              {t.reject}
            </button>
          </>
        )}
      </div>
    </form>
  );
}

function Field({
  name,
  label,
  hint,
  error,
  children,
}: {
  name: DraftField;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={`field-${name}`}>{label}</label>
      {children}
      {error && (
        <span id={`error-${name}`} className={`${styles.fieldError} error-text`} role="alert">
          {error}
        </span>
      )}
      {hint && (
        <small id={`hint-${name}`} className={styles.hint}>
          {hint}
        </small>
      )}
    </div>
  );
}
