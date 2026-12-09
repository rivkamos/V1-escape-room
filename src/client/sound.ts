"use client";

/**
 * Subtle sound effects, synthesised with the Web Audio API (no audio files, no music).
 *
 *   import { play } from "../client/sound";
 *   play("correct");
 *
 * `play` is a no-op while muted, on the server, or when the browser has no Web Audio.
 * The mute choice is saved in localStorage and shared by every tab of the site.
 */

export const SOUND_NAMES = ["correct", "wrong", "hint", "advance", "unlock"] as const;

/**
 * - `correct`: a right answer (yours or a teammate's)
 * - `wrong`: your wrong answer
 * - `hint`: a hint opened (manual or automatic)
 * - `advance`: the room moved on to the next puzzle or zone
 * - `unlock`: a door, safe or chest opens
 */
export type SoundName = (typeof SOUND_NAMES)[number];

const MUTE_KEY = "escape-room:muted";
/** Overall loudness. Kept low on purpose: the game is played at home, next to other people. */
const MASTER_GAIN = 0.12;

// ---------- mute preference ----------

const listeners = new Set<() => void>();
let mutedCache: boolean | undefined;

/** True when the player turned sounds off. Defaults to false (sounds on). */
export function isMuted(): boolean {
  if (mutedCache === undefined) mutedCache = readStoredMute();
  return mutedCache;
}

/** Turns sounds off/on and saves the choice. */
export function setMuted(muted: boolean): void {
  mutedCache = muted;
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Storage may be blocked (private mode); the choice still holds for this page.
  }
  if (muted) void context?.suspend();
  listeners.forEach((listener) => listener());
}

export function toggleMuted(): void {
  setMuted(!isMuted());
}

/** Calls `listener` whenever the mute state changes (here or in another tab). Returns an unsubscribe. */
export function subscribeMuted(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function onStorage(event: StorageEvent): void {
  if (event.key !== MUTE_KEY) return;
  mutedCache = readStoredMute();
  listeners.forEach((listener) => listener());
}

function readStoredMute(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

// ---------- playback ----------

let context: AudioContext | undefined;
let master: GainNode | undefined;

/** Plays a short effect. Safe to call anywhere; does nothing when muted or unsupported. */
export function play(name: SoundName): void {
  if (typeof window === "undefined" || isMuted()) return;
  const ctx = audio();
  if (!ctx || !master) return;
  // Browsers start the context suspended until a user gesture; resume is a no-op once running.
  if (ctx.state === "suspended") void ctx.resume();
  RECIPES[name](ctx, master, ctx.currentTime + 0.01);
}

function audio(): AudioContext | undefined {
  if (context) return context;
  const Ctor = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return undefined;
  context = new Ctor();
  master = context.createGain();
  master.gain.value = MASTER_GAIN;
  master.connect(context.destination);
  return context;
}

type Recipe = (ctx: AudioContext, out: AudioNode, t: number) => void;

/** One enveloped oscillator note: quick attack, exponential decay. Frequency may glide to `toFreq`. */
function tone(
  ctx: AudioContext,
  out: AudioNode,
  t: number,
  { freq, toFreq, duration, type = "sine", volume = 1 }: { freq: number; toFreq?: number; duration: number; type?: OscillatorType; volume?: number },
): void {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (toFreq) osc.frequency.exponentialRampToValueAtTime(toFreq, t + duration);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(volume, t + 0.015);
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(env).connect(out);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

/** Low-passed noise burst: stone scraping, a heavy door. */
function rumble(ctx: AudioContext, out: AudioNode, t: number, duration: number, volume: number): void {
  const length = Math.ceil(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(700, t);
  filter.frequency.exponentialRampToValueAtTime(180, t + duration);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(volume, t + 0.08);
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  source.connect(filter).connect(env).connect(out);
  source.start(t);
  source.stop(t + duration);
}

const RECIPES: Record<SoundName, Recipe> = {
  // Two soft rising notes (E5 → A5).
  correct(ctx, out, t) {
    tone(ctx, out, t, { freq: 659.25, duration: 0.18, volume: 0.8 });
    tone(ctx, out, t + 0.11, { freq: 880, duration: 0.32, volume: 0.8 });
  },
  // A short, low, falling tone. Gentle, not a buzzer.
  wrong(ctx, out, t) {
    tone(ctx, out, t, { freq: 220, toFreq: 150, duration: 0.3, type: "triangle", volume: 0.9 });
  },
  // A small bell: a high partial over its fifth.
  hint(ctx, out, t) {
    tone(ctx, out, t, { freq: 1318.5, duration: 0.6, volume: 0.45 });
    tone(ctx, out, t, { freq: 1975.5, duration: 0.35, volume: 0.2 });
  },
  // A warm rising arpeggio (C5 E5 G5 C6).
  advance(ctx, out, t) {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) =>
      tone(ctx, out, t + i * 0.09, { freq, duration: 0.35, type: "triangle", volume: 0.55 }),
    );
  },
  // A latch click, then a stone door sliding open.
  unlock(ctx, out, t) {
    tone(ctx, out, t, { freq: 1800, toFreq: 900, duration: 0.05, type: "square", volume: 0.25 });
    tone(ctx, out, t + 0.07, { freq: 1400, toFreq: 700, duration: 0.05, type: "square", volume: 0.2 });
    rumble(ctx, out, t + 0.12, 0.9, 0.9);
  },
};
