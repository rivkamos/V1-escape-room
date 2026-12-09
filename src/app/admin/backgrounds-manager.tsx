"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { chooseBackground, deleteBackground, getBackgrounds, uploadBackground } from "../../client/admin-api";
import type { AdminPuzzle } from "../../shared/admin";
import {
  BACKGROUND_UPLOAD_TYPES,
  BUILTIN_BACKGROUNDS,
  MAX_BACKGROUND_BYTES,
  type AdminBackgrounds,
  type BackgroundImage,
} from "../../shared/backgrounds";
import { errorText, texts } from "../../texts";
import styles from "./admin.module.css";

const t = texts.admin.backgrounds;
const ACCEPT = Object.keys(BACKGROUND_UPLOAD_TYPES).join(",");
const dateFormat = new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short" });

/** A library image's name, for options, previews and buttons. */
function imageName(image: BackgroundImage): string {
  if (image.builtin) return t.builtinNames[image.id as keyof typeof BUILTIN_BACKGROUNDS];
  return t.uploadName(dateFormat.format(new Date(image.createdAt!)), Math.ceil((image.size ?? 0) / 1024));
}

type Status = { kind: "ok" | "error"; text: string } | null;

/**
 * Room backgrounds (#18): upload images, then choose one per zone and, optionally, per puzzle.
 * Every change is saved at once and the server pushes it to the open rooms.
 */
export function BackgroundsManager({
  puzzles,
  onAuthError,
  onClose,
}: {
  puzzles: AdminPuzzle[] | null;
  onAuthError: (code: string) => boolean;
  onClose: () => void;
}) {
  const [state, setState] = useState<AdminBackgrounds | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const loaded = useCallback(
    (result: Awaited<ReturnType<typeof getBackgrounds>>) => {
      if (result.ok) setState(result.value);
      else if (!onAuthError(result.code)) setLoadError(errorText(result.code));
    },
    [onAuthError],
  );

  const load = useCallback(async () => {
    setLoadError(null);
    loaded(await getBackgrounds());
  }, [loaded]);

  useEffect(() => {
    heading.current?.focus();
    let cancelled = false;
    void getBackgrounds().then((result) => {
      if (!cancelled) loaded(result);
    });
    return () => {
      cancelled = true;
    };
  }, [loaded]);

  /** Runs one change; the reply is the new state. */
  async function change(request: Promise<{ ok: true; value: AdminBackgrounds } | { ok: false; code: string }>, done: string) {
    setBusy(true);
    setStatus(null);
    const result = await request;
    setBusy(false);
    if (result.ok) {
      setState(result.value);
      setStatus({ kind: "ok", text: done });
    } else if (!onAuthError(result.code)) {
      setStatus({ kind: "error", text: errorText(result.code) });
    }
  }

  const images = state?.images ?? [];
  const uploads = images.filter((i) => !i.builtin);
  const ownChoice = new Map((state?.puzzles ?? []).map((p) => [p.puzzleId, p.image]));

  return (
    <section className={styles.list} aria-labelledby="backgrounds-heading">
      <div className={styles.toolbar}>
        <h2 id="backgrounds-heading" ref={heading} tabIndex={-1}>
          {t.heading}
        </h2>
        <button type="button" onClick={onClose}>
          {t.back}
        </button>
      </div>
      <p className={styles.muted}>{t.intro}</p>
      <p className={styles.notice}>{t.reminder}</p>

      <p
        className={`${styles.message} ${status?.kind === "error" ? "error-text" : "success-text"}`}
        role="status"
      >
        {status?.text}
      </p>

      {loadError && (
        <p className="error-text" role="alert">
          {loadError}{" "}
          <button type="button" onClick={() => void load()}>
            {texts.admin.retry}
          </button>
        </p>
      )}
      {state === null && !loadError && (
        <p role="status" className={styles.muted}>
          {t.loading}
        </p>
      )}

      {state !== null && (
        <>
          <UploadForm
            disabled={busy}
            onUpload={async (file) => {
              setBusy(true);
              setStatus(null);
              const result = await uploadBackground(file);
              setBusy(false);
              if (result.ok) {
                setState(result.value.backgrounds);
                setStatus({ kind: "ok", text: t.uploaded });
                return null;
              }
              if (onAuthError(result.code)) return null;
              return result.code === "body_too_large" ? t.tooLarge : errorText(result.code);
            }}
          />

          <section className={`panel ${styles.zone}`} aria-labelledby="bg-zones">
            <h3 id="bg-zones">{t.zonesHeading}</h3>
            <ul className={styles.bgRows}>
              {state.zones.map((zone, i) => {
                const name = texts.admin.zoneHeading(i + 1, texts.admin.zoneNames[i]!);
                return (
                  <li key={zone.id} className={styles.bgRow}>
                    <Preview url={zone.url} name={name} />
                    <ChoiceSelect
                      id={`bg-zone-${i + 1}`}
                      label={name}
                      value={zone.image}
                      defaultLabel={t.zoneDefault}
                      images={images}
                      disabled={busy}
                      onChange={(image) => void change(chooseBackground({ zone: i + 1 }, image), t.saved)}
                    />
                  </li>
                );
              })}
            </ul>
          </section>

          <section className={`panel ${styles.zone}`} aria-labelledby="bg-puzzles">
            <h3 id="bg-puzzles">{t.puzzlesHeading}</h3>
            <p className={styles.muted}>{t.puzzlesIntro}</p>
            {puzzles === null || puzzles.length === 0 ? (
              <p>{puzzles === null ? texts.admin.loading : t.noPuzzles}</p>
            ) : (
              <ul className={styles.bgRows}>
                {puzzles.map((puzzle) => {
                  const own = ownChoice.get(puzzle.id) ?? null;
                  const url =
                    state.puzzles.find((p) => p.puzzleId === puzzle.id)?.url ?? state.zones[puzzle.zone - 1]?.url;
                  return (
                    <li key={puzzle.id} className={styles.bgRow}>
                      {url && <Preview url={url} name={puzzle.title} />}
                      <ChoiceSelect
                        id={`bg-puzzle-${puzzle.id}`}
                        label={`${texts.admin.zoneNames[puzzle.zone - 1] ?? ""} · ${puzzle.title}`}
                        value={own}
                        defaultLabel={t.puzzleDefault}
                        images={images}
                        disabled={busy}
                        onChange={(image) => void change(chooseBackground({ puzzleId: puzzle.id }, image), t.saved)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={`panel ${styles.zone}`} aria-labelledby="bg-library">
            <h3 id="bg-library">{t.libraryHeading}</h3>
            {uploads.length === 0 ? (
              <p className={styles.muted}>{t.noUploads}</p>
            ) : (
              <ul className={styles.library}>
                {uploads.map((image) => {
                  const name = imageName(image);
                  return (
                    <li key={image.id} className={styles.libraryItem}>
                      <Preview url={image.url} name={name} />
                      <span className={styles.hint}>{name}</span>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={t.removeLabel(name)}
                        onClick={() => {
                          if (window.confirm(t.removeConfirm)) void change(deleteBackground(image.id), t.removed);
                        }}
                      >
                        {t.remove}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </section>
  );
}

function Preview({ url, name }: { url: string; name: string }) {
  return (
    <span
      className={styles.preview}
      role="img"
      aria-label={t.preview(name)}
      style={{ backgroundImage: `url("${url}")` }}
    />
  );
}

function ChoiceSelect({
  id,
  label,
  value,
  defaultLabel,
  images,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  defaultLabel: string;
  images: BackgroundImage[];
  disabled: boolean;
  onChange: (image: string | null) => void;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>
        <bdi>{label}</bdi>
      </label>
      <select
        id={id}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
      >
        <option value="">{defaultLabel}</option>
        {images.map((image) => (
          <option key={image.id} value={image.id}>
            {imageName(image)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Picks one file and uploads it; the parent returns an error text, or null when it went through. */
function UploadForm({ disabled, onUpload }: { disabled: boolean; onUpload: (file: File) => Promise<string | null> }) {
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    const file = input.current?.files?.[0];
    let problem: string | null = null;
    if (!file) problem = t.noFile;
    else if (!Object.hasOwn(BACKGROUND_UPLOAD_TYPES, file.type)) problem = t.wrongType;
    else if (file.size > MAX_BACKGROUND_BYTES) problem = t.tooLarge;
    else problem = await onUpload(file);
    setError(problem);
    if (problem) input.current?.focus();
    else if (input.current) input.current.value = "";
  }

  return (
    <form className={`panel ${styles.zone} ${styles.upload}`} onSubmit={onSubmit} noValidate aria-labelledby="bg-upload">
      <h3 id="bg-upload">{t.uploadHeading}</h3>
      <div className={styles.field}>
        <label htmlFor="bg-file">{t.fileLabel}</label>
        <input
          ref={input}
          id="bg-file"
          type="file"
          accept={ACCEPT}
          aria-invalid={error !== null}
          aria-describedby={error ? "bg-file-error bg-file-hint" : "bg-file-hint"}
          onChange={() => setError(null)}
        />
        {error && (
          <span id="bg-file-error" className={`${styles.fieldError} error-text`} role="alert">
            {error}
          </span>
        )}
        <small id="bg-file-hint" className={styles.hint}>
          {t.fileHint}
        </small>
      </div>
      <button className="primary" type="submit" disabled={disabled} aria-busy={disabled}>
        {t.upload}
      </button>
    </form>
  );
}
