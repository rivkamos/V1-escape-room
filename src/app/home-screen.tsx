"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { getBrowserId, getSavedNickname, saveNickname } from "../client/identity";
import { createRoom, joinRoom, type RoomResult } from "../client/rooms-api";
import { MAX_CODE_LENGTH, MAX_NICKNAME_LENGTH, MIN_CODE_LENGTH, type PlayerInput } from "../shared/rooms";
import { errorText, texts } from "../texts";
import styles from "./rooms.module.css";

type Mode = "choose" | "join";

/** Nickname plus the two entry options: open a new room, or join one with a code. */
export function HomeScreen() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<Mode>("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // localStorage and the URL exist only in the browser, so read them after hydration.
  useEffect(() => {
    const saved = getSavedNickname();
    const codeFromUrl = new URLSearchParams(window.location.search).get("code");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from browser-only storage
    if (saved) setNickname(saved);
    if (codeFromUrl) {
      setCode(codeFromUrl);
      setMode("join");
    }
  }, []);

  async function enter(action: (input: PlayerInput) => Promise<RoomResult>) {
    setBusy(true);
    setError(null);
    const result = await action({ nickname, browserId: getBrowserId() });
    if (result.ok) {
      saveNickname(result.entry.player.nickname);
      router.push(`/room/${result.entry.room.code}`);
      return;
    }
    setError(errorText(result.code));
    setBusy(false);
  }

  function onCreate(event: FormEvent) {
    event.preventDefault();
    void enter(createRoom);
  }

  function onJoin(event: FormEvent) {
    event.preventDefault();
    void enter((input) => joinRoom(code, input));
  }

  return (
    <form className={styles.panel} onSubmit={mode === "join" ? onJoin : onCreate}>
      <label className={styles.field}>
        <span>{texts.home.nicknameLabel}</span>
        <input
          name="nickname"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={MAX_NICKNAME_LENGTH}
          autoComplete="nickname"
          required
        />
        <small className={styles.hint}>{texts.home.nicknameHint}</small>
      </label>

      {mode === "choose" ? (
        <div className={styles.actions}>
          <button className="primary" type="submit" disabled={busy}>
            {texts.home.createRoom}
          </button>
          <button type="button" onClick={() => setMode("join")} disabled={busy}>
            {texts.home.joinWithCode}
          </button>
        </div>
      ) : (
        <>
          <label className={styles.field}>
            <span>{texts.home.codeLabel}</span>
            <input
              name="code"
              className={styles.code}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              minLength={MIN_CODE_LENGTH}
              maxLength={MAX_CODE_LENGTH}
              dir="ltr"
              autoComplete="off"
              autoFocus
              required
            />
          </label>
          <div className={styles.actions}>
            <button className="primary" type="submit" disabled={busy}>
              {texts.home.join}
            </button>
            <button type="button" onClick={() => setMode("choose")} disabled={busy}>
              {texts.home.back}
            </button>
          </div>
        </>
      )}

      <p className={styles.message} role="alert" aria-live="polite">
        {busy ? texts.home.working : error}
      </p>
    </form>
  );
}
