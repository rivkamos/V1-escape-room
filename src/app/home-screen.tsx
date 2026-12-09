"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { getBrowserId, getSavedNickname, saveNickname } from "../client/identity";
import { createRoom, joinRoom, type RoomResult } from "../client/rooms-api";
import { MAX_CODE_LENGTH, MAX_NICKNAME_LENGTH, MIN_CODE_LENGTH, type PlayerInput } from "../shared/rooms";
import { errorText, texts } from "../texts";
import styles from "./rooms.module.css";

type Mode = "choose" | "create" | "join";
type Field = "nickname" | "code";

interface FormError {
  text: string;
  /** The field the error belongs to: shown under it and focused. Null for errors of the whole form. */
  field: Field | null;
}

/** Server error codes that point at one field. */
const ERROR_FIELD: Record<string, Field> = {
  invalid_nickname: "nickname",
  nickname_taken: "nickname",
  room_not_found: "code",
  room_closed: "code",
  room_full: "code",
};

const CODE_PATTERN = new RegExp(`^[A-Z]{${MIN_CODE_LENGTH},${MAX_CODE_LENGTH}}$`);

/**
 * S01 opening actions (open a room, join with a code) and S02, the focused panel for the nickname
 * and, when joining, the room code. Errors are shown under the faulty field, which gets the focus.
 */
export function HomeScreen() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<Mode>("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const nicknameInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const joinButton = useRef<HTMLButtonElement>(null);
  const previousMode = useRef<Mode>(mode);

  // localStorage and the URL exist only in the browser, so read them after hydration.
  useEffect(() => {
    const saved = getSavedNickname();
    const codeFromUrl = new URLSearchParams(window.location.search).get("code");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from browser-only storage
    if (saved) setNickname(saved);
    if (codeFromUrl) {
      setCode(codeFromUrl.toUpperCase());
      setMode("join");
    }
  }, []);

  // Back on the opening actions: return the focus to the action the player came from.
  useEffect(() => {
    if (mode === "choose" && previousMode.current !== "choose") {
      (previousMode.current === "join" ? joinButton : createButton).current?.focus();
    }
    previousMode.current = mode;
  }, [mode]);

  function fail(next: FormError) {
    setError(next);
    if (next.field === "nickname") nicknameInput.current?.focus();
    if (next.field === "code") codeInput.current?.focus();
  }

  async function enter(action: (input: PlayerInput) => Promise<RoomResult>) {
    setBusy(true);
    setError(null);
    const result = await action({ nickname, browserId: getBrowserId() });
    if (result.ok) {
      saveNickname(result.entry.player.nickname);
      router.push(`/room/${result.entry.room.code}`);
      return;
    }
    setBusy(false);
    fail({ text: errorText(result.code), field: ERROR_FIELD[result.code] ?? null });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (nickname.trim() === "") return fail({ text: errorText("invalid_nickname"), field: "nickname" });
    if (mode === "create") return void enter(createRoom);
    const trimmed = code.trim();
    if (!CODE_PATTERN.test(trimmed)) return fail({ text: texts.home.codeInvalid, field: "code" });
    void enter((input) => joinRoom(trimmed, input));
  }

  function open(next: Mode) {
    setError(null);
    setMode(next);
  }

  if (mode === "choose") {
    return (
      <div className={styles.openingActions}>
        <button ref={createButton} className="primary" type="button" onClick={() => open("create")}>
          {texts.home.createRoom}
        </button>
        <button ref={joinButton} type="button" onClick={() => open("join")}>
          {texts.home.joinWithCode}
        </button>
      </div>
    );
  }

  const joining = mode === "join";
  const fieldError = (field: Field) =>
    error?.field === field ? (
      <span id={`${field}-error`} className={`${styles.fieldError} error-text`} role="alert">
        {error.text}
      </span>
    ) : null;
  const describedBy = (field: Field, hint: string) => (error?.field === field ? `${field}-error ${hint}` : hint);

  return (
    <form className={`panel ${styles.entry}`} onSubmit={onSubmit} noValidate aria-labelledby="entry-heading">
      <h2 id="entry-heading">{joining ? texts.home.joinHeading : texts.home.createHeading}</h2>

      <div className={styles.field}>
        <label htmlFor="nickname">{texts.home.nicknameLabel}</label>
        <input
          ref={nicknameInput}
          id="nickname"
          name="nickname"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={MAX_NICKNAME_LENGTH}
          autoComplete="nickname"
          autoFocus={!joining || nickname === "" || code !== ""}
          aria-invalid={error?.field === "nickname"}
          aria-describedby={describedBy("nickname", "nickname-hint")}
          required
        />
        {fieldError("nickname")}
        <small id="nickname-hint" className={styles.hint}>
          {texts.home.nicknameHint}
        </small>
      </div>

      {joining && (
        <div className={styles.field}>
          <label htmlFor="code">{texts.home.codeLabel}</label>
          <input
            ref={codeInput}
            id="code"
            name="code"
            className={`${styles.codeInput} ltr`}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={MAX_CODE_LENGTH}
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            autoFocus={nickname !== "" && code === ""}
            aria-invalid={error?.field === "code"}
            aria-describedby={describedBy("code", "code-hint")}
            required
          />
          {fieldError("code")}
          <small id="code-hint" className={styles.hint}>
            {texts.home.codeHint}
          </small>
        </div>
      )}

      {error && error.field === null && (
        <p className={`${styles.formError} error-text`} role="alert">
          {error.text}
        </p>
      )}

      <div className={styles.entryActions}>
        <button className="primary" type="submit" disabled={busy} aria-busy={busy}>
          {busy ? texts.home.working : joining ? texts.home.join : texts.home.create}
        </button>
        <button type="button" onClick={() => open("choose")} disabled={busy}>
          {texts.home.back}
        </button>
      </div>
    </form>
  );
}
