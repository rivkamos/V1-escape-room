"use client";

import { useSyncExternalStore } from "react";
import { isMuted, subscribeMuted, toggleMuted } from "../client/mute";
import { play } from "../client/sound";
import { texts } from "../texts";

/** Always-visible sound on/off switch. The choice is saved in localStorage (see `src/client/mute.ts`). */
export function MuteToggle() {
  // Server render and first paint assume "sound on"; the stored choice applies right after hydration.
  const muted = useSyncExternalStore(subscribeMuted, isMuted, () => false);
  const label = muted ? texts.sound.unmute : texts.sound.mute;

  function onClick() {
    toggleMuted();
    // Confirm "sound on" with a soft cue, so the player hears the volume they will get.
    if (muted) play("hint");
  }

  return (
    <button type="button" className="mute-toggle" aria-pressed={muted} aria-label={label} title={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        {muted ? (
          <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
        ) : (
          <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
        )}
      </svg>
      <span>{muted ? texts.sound.mutedState : texts.sound.onState}</span>
    </button>
  );
}
