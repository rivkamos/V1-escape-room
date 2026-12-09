"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { checkSession, forgetToken, listPuzzles, loadContentDrafts, login, savedToken } from "../../client/admin-api";
import type { AdminPuzzle } from "../../shared/admin";
import { errorText, texts } from "../../texts";
import styles from "./admin.module.css";
import { BackgroundsManager } from "./backgrounds-manager";
import type { Draft } from "./draft";
import { PuzzleEditor } from "./puzzle-editor";
import { StatusBadge } from "./status-badge";

type Screen =
  | { name: "checking" }
  | { name: "login"; notice?: string; resume?: { puzzle: AdminPuzzle | null; draft: Draft } }
  | { name: "list" }
  | { name: "edit"; puzzle: AdminPuzzle | null; resumeDraft?: Draft }
  | { name: "backgrounds" };

/**
 * The admin screen: login with the admin password, then the puzzle list and the editor. Any
 * `admin_unauthorized` answer (expired or refused login) brings the login form back.
 */
export function AdminScreen() {
  const [screen, setScreen] = useState<Screen>({ name: "checking" });
  const [puzzles, setPuzzles] = useState<AdminPuzzle[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [lastEdited, setLastEdited] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<{ busy: boolean; notice: string | null; error: string | null }>({
    busy: false,
    notice: null,
    error: null,
  });

  const loggedOut = useCallback((code?: string, resume?: { puzzle: AdminPuzzle | null; draft: Draft }) => {
    forgetToken();
    setPuzzles(null);
    setScreen({ name: "login", notice: code ? errorText(code) : undefined, resume });
  }, []);

  /** Handles a failed request: back to login when the token is no longer good. True if handled. */
  const handleAuthError = useCallback(
    (code: string, resume?: { puzzle: AdminPuzzle | null; draft: Draft }): boolean => {
      if (code !== "admin_unauthorized" && code !== "admin_disabled") return false;
      loggedOut(code, resume);
      return true;
    },
    [loggedOut],
  );

  const reload = useCallback(async () => {
    setListError(null);
    const result = await listPuzzles();
    if (result.ok) setPuzzles(result.value);
    else if (!handleAuthError(result.code)) setListError(errorText(result.code));
  }, [handleAuthError]);

  /** Loads Claude's content drafts (issue #19) into the list as drafts. */
  const loadDrafts = useCallback(async () => {
    setDrafts({ busy: true, notice: null, error: null });
    const result = await loadContentDrafts();
    if (result.ok) {
      setDrafts({ busy: false, notice: texts.admin.draftsLoaded(result.value.added, result.value.alreadyLoaded), error: null });
      void reload();
    } else {
      setDrafts({ busy: false, notice: null, error: errorText(result.code) });
      handleAuthError(result.code);
    }
  }, [handleAuthError, reload]);

  // sessionStorage exists only in the browser: check a saved login after hydration.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!savedToken()) return setScreen({ name: "login" });
      const session = await checkSession();
      if (cancelled) return;
      if (session.ok) {
        setScreen({ name: "list" });
        void reload();
      } else {
        loggedOut(session.code === "admin_unauthorized" ? undefined : session.code);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loggedOut, reload]);

  if (screen.name === "checking") {
    return (
      <p role="status" className={styles.muted}>
        {texts.admin.working}
      </p>
    );
  }

  if (screen.name === "login") {
    return (
      <LoginForm
        notice={screen.notice}
        onLoggedIn={() => {
          // Logged out in the middle of an edit: back to the editor with the unsaved changes.
          const resume = screen.resume;
          setScreen(resume ? { name: "edit", puzzle: resume.puzzle, resumeDraft: resume.draft } : { name: "list" });
          void reload();
        }}
      />
    );
  }

  if (screen.name === "edit") {
    return (
      <PuzzleEditor
        puzzle={screen.puzzle}
        resumeDraft={screen.resumeDraft}
        onAuthError={handleAuthError}
        onSaved={(saved) => {
          setLastEdited(saved.id);
          setPuzzles((list) => list && upsert(list, saved));
        }}
        onClose={() => {
          setScreen({ name: "list" });
          void reload();
        }}
      />
    );
  }

  if (screen.name === "backgrounds") {
    return (
      <BackgroundsManager
        puzzles={puzzles}
        onAuthError={handleAuthError}
        onClose={() => setScreen({ name: "list" })}
      />
    );
  }

  return (
    <PuzzleList
      puzzles={puzzles}
      error={listError}
      focusId={lastEdited}
      onRetry={() => void reload()}
      onEdit={(puzzle) => {
        setLastEdited(puzzle?.id ?? null);
        setScreen({ name: "edit", puzzle });
      }}
      onLogout={() => loggedOut()}
      drafts={drafts}
      onLoadDrafts={() => void loadDrafts()}
      onBackgrounds={() => setScreen({ name: "backgrounds" })}
    />
  );
}

function upsert(list: AdminPuzzle[], puzzle: AdminPuzzle): AdminPuzzle[] {
  return list.some((p) => p.id === puzzle.id) ? list.map((p) => (p.id === puzzle.id ? puzzle : p)) : [...list, puzzle];
}

function LoginForm({ notice, onLoggedIn }: { notice?: string; onLoggedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password === "") {
      setError(texts.admin.passwordRequired);
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const result = await login(password);
    if (result.ok) return onLoggedIn();
    setBusy(false);
    setPassword("");
    setError(errorText(result.code));
    input.current?.focus();
  }

  return (
    <form className={`panel ${styles.login}`} onSubmit={onSubmit} noValidate aria-labelledby="login-heading">
      <h2 id="login-heading">{texts.admin.loginHeading}</h2>
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      <div className={styles.field}>
        <label htmlFor="admin-password">{texts.admin.passwordLabel}</label>
        <input
          ref={input}
          id="admin-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus
          aria-invalid={error !== null}
          aria-describedby={error ? "admin-password-error admin-password-hint" : "admin-password-hint"}
        />
        {error && (
          <span id="admin-password-error" className={`${styles.fieldError} error-text`} role="alert">
            {error}
          </span>
        )}
        <small id="admin-password-hint" className={styles.hint}>
          {texts.admin.passwordHint}
        </small>
      </div>
      <button className="primary" type="submit" disabled={busy} aria-busy={busy}>
        {busy ? texts.admin.working : texts.admin.login}
      </button>
    </form>
  );
}

function PuzzleList({
  puzzles,
  error,
  focusId,
  onRetry,
  onEdit,
  onLogout,
  drafts,
  onLoadDrafts,
  onBackgrounds,
}: {
  puzzles: AdminPuzzle[] | null;
  error: string | null;
  focusId: string | null;
  onRetry: () => void;
  onEdit: (puzzle: AdminPuzzle | null) => void;
  onLogout: () => void;
  drafts: { busy: boolean; notice: string | null; error: string | null };
  onLoadDrafts: () => void;
  onBackgrounds: () => void;
}) {
  const t = texts.admin;
  const focused = useRef(false);
  const focusRef = useCallback((button: HTMLButtonElement | null) => {
    // Back from the editor: return the focus to the puzzle that was edited.
    if (button && !focused.current) {
      focused.current = true;
      button.focus();
    }
  }, []);

  const zones = t.zoneNames.map((name, i) => ({
    zone: i + 1,
    name,
    puzzles: (puzzles ?? []).filter((p) => p.zone === i + 1),
  }));

  return (
    <section className={styles.list} aria-labelledby="puzzles-heading">
      <div className={styles.toolbar}>
        <h2 id="puzzles-heading">{t.puzzlesHeading}</h2>
        <button className="primary" type="button" onClick={() => onEdit(null)}>
          {t.newPuzzle}
        </button>
        <button type="button" onClick={onLoadDrafts} disabled={drafts.busy} aria-busy={drafts.busy} aria-describedby="load-drafts-hint">
          {drafts.busy ? t.working : t.loadDrafts}
        </button>
        <button type="button" onClick={onBackgrounds}>
          {t.backgrounds.open}
        </button>
        <button type="button" onClick={onLogout}>
          {t.logout}
        </button>
      </div>
      <p className={styles.muted}>{t.puzzlesIntro}</p>
      <p id="load-drafts-hint" className={styles.muted}>
        {t.loadDraftsHint}
      </p>
      <p role="status" className={styles.notice} hidden={!drafts.notice}>
        {drafts.notice}
      </p>
      {drafts.error && (
        <p className="error-text" role="alert">
          {drafts.error}
        </p>
      )}

      {error && (
        <p className="error-text" role="alert">
          {error}{" "}
          <button type="button" onClick={onRetry}>
            {t.retry}
          </button>
        </p>
      )}
      {puzzles === null && !error && (
        <p role="status" className={styles.muted}>
          {t.loading}
        </p>
      )}
      {puzzles !== null && puzzles.length === 0 && <p>{t.noPuzzles}</p>}

      {puzzles !== null &&
        puzzles.length > 0 &&
        zones.map(({ zone, name, puzzles: inZone }) => (
          <section key={zone} className={`panel ${styles.zone}`} aria-labelledby={`zone-${zone}`}>
            <h3 id={`zone-${zone}`}>{t.zoneHeading(zone, name)}</h3>
            {inZone.length === 0 ? (
              <p className={styles.muted}>—</p>
            ) : (
              <ul className={styles.rows}>
                {inZone.map((puzzle) => (
                  <li key={puzzle.id} className={styles.row}>
                    <span className={styles.order}>
                      {t.orderPrefix} <span className="ltr">{puzzle.order}</span>
                    </span>
                    <span className={styles.rowTitle}>
                      <bdi>{puzzle.title}</bdi>
                      <span className={styles.rowMeta}>
                        {t.types[puzzle.type]}
                        {puzzle.isExitPuzzle && ` · ${t.exitBadge}`}
                        {!puzzle.playable && ` · ${t.notPlayable}`}
                      </span>
                    </span>
                    <StatusBadge status={puzzle.status} />
                    <button
                      type="button"
                      ref={puzzle.id === focusId ? focusRef : undefined}
                      onClick={() => onEdit(puzzle)}
                      aria-label={`${t.edit}: ${puzzle.title}`}
                    >
                      {t.edit}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
    </section>
  );
}
